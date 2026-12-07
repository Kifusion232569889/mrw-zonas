/* Listas del día en el móvil, para que el nº de envío (código de barras o texto) dé la ruta sin leer la dirección:
   - Lista de la nodriza «Lista (N).xls» (en realidad XML): nº envío + CP + dirección → la zona se calcula al cargar.
   - Excel del panel (asignados/entregas): nº envío → código de mensajero.
   En el móvil (localStorage) solo se guarda nº envío → zona / mensajero y la dirección de entrega (para «Cómo llegar»):
   ni nombres ni teléfonos.
   Nada se publica. API (global MRVEnvios): cargar(files), info(), buscar(texto), borrar(). Node: module.exports. */
(function (root) {
  'use strict';
  const KEY = 'mrv_envios_v2';
  const norm = (s) => String(s == null ? '' : s).toUpperCase().replace(/[^0-9A-Z]/g, '');
  const dep = (glob, file) => root[glob] || (typeof require === 'function' ? require(file) : null);
  let cache = null; // { fuentes: [{tipo, nombre, n}], cargado, map: {envío: {z,t} | {r}}, largos }

  const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);

  function cargaScript(src) {
    return new Promise((ok, ko) => {
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => ko(new Error('No carga ' + src));
      document.head.append(s);
    });
  }

  // ---- Lista de la nodriza (XML «ArrayOfEntregasExcelResponse», datos en atributos) ----
  const decX = (s) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  const decEnt = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
  const esLista = (txt) => /<ArrayOfEntregasExcelResponse/.test(txt.slice(0, 600));

  function leerListaXML(xml) {
    const filas = [];
    const reItem = /<EntregasExcelResponse\b([^>]*)>/g;
    let m;
    while ((m = reItem.exec(xml))) {
      const a = {};
      m[1].replace(/([^\s="]+)="([^"]*)"/g, (x, k, v) => { a[decX(k).toLowerCase()] = decEnt(v).trim(); return ''; });
      const envio = a['nº envío'] || a['n envío'] || a['nº envio'] || '';
      if (!envio) continue;
      filas.push({ envio, cp: a['cp destinatario'] || '', dir: a['dirección de entrega'] || '', pob: a['población destinatario'] || '' });
    }
    return filas;
  }

  /** Dirección de la lista («CALLE JOSEP PERE I JACAS 36-08810-SA 0») → { calle, num }. */
  function partirDir(dir) {
    const t = String(dir || '').replace(/-\s*\d{4,5}\s*-.*$/, '').replace(/\s+0$/, '').trim();
    const E = dep('MRVEtiqueta', './etiqueta.js');
    const r = E && E.parseLinea(t);
    if (r) return r;
    const m = t.match(/^(.*?)[,\s]+(\d{1,4})\b/);
    return m ? { calle: m[1], num: m[2] } : { calle: t, num: '' };
  }

  /** Filas de la lista → mapa nº envío → { z: zona, t: 'calle'|'aprox'|'cp'|'fuera'|'sin' }. */
  function zonasLista(filas, db) {
    const D = dep('MRVDir', './direccion.js');
    const map = {};
    for (const f of filas) {
      const cp = D.normCP(f.cp), p = partirDir(f.dir);
      const r = D.buscar(db, { cp, calle: p.calle, num: p.num });
      let t = 'sin';
      if (!db.cps[cp] && /^\d{5}$/.test(cp) && !(r && r.calle)) t = 'fuera';
      else if (r && r.calle) t = r.aprox ? 'aprox' : 'calle';
      else if (r && r.zona) t = 'cp';
      const k = norm(f.envio);
      const d = [[p.calle, p.num].filter(Boolean).join(' '), [cp, f.pob].filter(Boolean).join(' ')].filter(Boolean).join(', ');
      map[k] = { z: t === 'fuera' || t === 'sin' ? '' : r.zona, t, d };
      if (typeof module !== 'undefined') Object.assign(map[k], { cp, dirCorta: (p.calle || '').slice(0, 14) + ' ' + p.num }); // solo pruebas en Node
    }
    return { map };
  }

  // ---- Excel del panel: nº envío → mensajero (asignados mandan sobre entregas) ----
  function construir(asignados, entregas) {
    const map = {};
    const add = (r) => {
      if (!/^\d+$/.test(r.courier || '') || r.courier === '0') return;
      const k = norm(r.envio);
      if (k.length >= 6) map[k] = r.courier;
    };
    entregas.forEach(add); asignados.forEach(add);
    return map;
  }

  function fijar(datos) {
    const largos = [...new Set(Object.keys(datos.map).map((k) => k.length))].sort((a, b) => b - a);
    cache = Object.assign({}, datos, { largos });
    return cache;
  }

  async function cargar(files) {
    const map = {}, fuentes = [];
    for (const f of files) {
      const buf = await f.arrayBuffer();
      const txt = new TextDecoder('utf-8').decode(buf.slice(0, 600));
      if (esLista(txt)) {
        const filas = leerListaXML(new TextDecoder('utf-8').decode(buf));
        const z = zonasLista(filas, root.MRV_DB).map;
        for (const [k, v] of Object.entries(z)) map[k] = Object.assign(map[k] || {}, { z: v.z, t: v.t, d: v.d });
        fuentes.push({ tipo: 'lista', nombre: f.name, n: filas.length });
      } else {
        if (!root.XLSX) await cargaScript('xlsx.js');
        const wb = root.XLSX.read(buf, { type: 'array' });
        const part = root.MRV.readWorkbook(root.XLSX, wb, f.name);
        const m = construir(part.asignados, part.entregas);
        for (const [k, r] of Object.entries(m)) map[k] = Object.assign(map[k] || {}, { r });
        fuentes.push({ tipo: 'excel', nombre: f.name, n: Object.keys(m).length });
      }
    }
    if (!Object.keys(map).length) throw new Error('No encuentro nº de envío en ' + files.map((f) => f.name).join(', '));
    const datos = { fuentes, cargado: Date.now(), map };
    const s = store(); if (s) s.setItem(KEY, JSON.stringify(datos));
    return fijar(datos);
  }

  function info() {
    if (!cache) {
      const s = store(), raw = s && s.getItem(KEY);
      if (raw) try { fijar(JSON.parse(raw)); } catch (e) { /* dato corrupto: se ignora */ }
    }
    if (!cache) return null;
    return { fuentes: cache.fuentes, n: Object.keys(cache.map).length, cargado: cache.cargado, viejo: Date.now() - cache.cargado > 18 * 3600e3 };
  }

  /** Busca un nº de envío cargado dentro de un texto (código de barras o una línea leída). → { envio, ruta?, zona?, tipo? } */
  function buscar(texto) {
    if (!info()) return null;
    for (const linea of String(texto || '').split(/\n/)) {
      const t = norm(linea);
      for (const L of cache.largos) {
        for (let i = 0; i + L <= t.length; i++) {
          const k = t.substr(i, L), v = cache.map[k];
          if (!v) continue;
          return typeof v === 'string' ? { envio: k, ruta: v } : { envio: k, ruta: v.r, zona: v.z, tipo: v.t, dir: v.d || '' };
        }
      }
    }
    return null;
  }

  function borrar() { cache = null; const s = store(); if (s) s.removeItem(KEY); }

  const api = { cargar, info, buscar, borrar, construir, fijar, norm, leerListaXML, zonasLista, partirDir };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MRVEnvios = api;
})(typeof self !== 'undefined' ? self : this);
