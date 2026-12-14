/* MRV búsquedas — lectura y agregación de Excel. Funciona en navegador (global MRV) y en Node (module.exports). */
(function (root) {
  'use strict';

  const norm = (s) =>
    String(s == null ? '' : s)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  // Códigos de servicio -> nombre legible. Los no listados se muestran tal cual.
  const SERVICIOS = {
    U10: 'Urgente 10', U10E: 'Urgente 10 expedición',
    U12: 'Urgente 12', U12E: 'Urgente 12 expedición',
    UMARITIMO: 'Marítimo',
    U14: 'Urgente 14', U14E: 'Urgente 14 expedición',
    U19: 'Urgente 19', U19E: 'Urgente 19 expedición',
    UBAG14: 'Bag 14', UBAG19: 'Bag 19',
    ECOM: 'E-commerce',
  };
  const servicioLabel = (raw) => {
    const t = String(raw == null ? '' : raw).trim();
    if (!t) return '(sin servicio)';
    return SERVICIOS[t.toUpperCase()] || t;
  };

  // Especificación de columnas (cabeceras normalizadas, comparación exacta).
  const ASIG = {
    envio: ['n envio'],
    courier: ['codigo mensajero'],
    servicio: ['servicio'],
    bultos: ['numero bultos'],
    destPob: ['poblacion destinatario'],
    origPob: ['poblacion remitente'],
    destCp: ['cp destinatario'],
    origCp: ['cp remitente'],
    destDir: ['direccion de entrega'],
    origDir: ['direccion de recogida'],
    cliente: ['cliente'],
    destNombre: ['nombre destinatario'],
    fecha: ['fecha envio'],
    estado: ['estado'],
  };
  const DET = {
    grupo: ['grupo'],
    envio: ['n envio'],
    courier: ['mensajero'],
    servicio: ['servicio'],
    bultos: ['total bultos'],
    destPob: ['poblacion'],
    destCp: ['codigo postal'],
    tipoVia: ['tipo via'],
    nombreVia: ['nombre via'],
    numVia: ['numero via'],
    receptor: ['nombre receptor'],
    cliente: ['cliente'],
    destNombre: ['nombre'],
    hora: ['fecha recogida entrega'],
    fecha: ['fecha envio'],
  };

  function mapColumns(headerRow, spec) {
    const hs = headerRow.map(norm);
    const cols = {};
    for (const key of Object.keys(spec)) {
      const i = hs.findIndex((h) => spec[key].includes(h));
      if (i >= 0) cols[key] = i;
    }
    return cols;
  }

  const has = (cols, ...keys) => keys.every((k) => k in cols);

  /** Detecta qué tipo de tabla es una hoja: 'asignados' | 'entregas' | null. */
  function detectSheet(rows) {
    const limit = Math.min(rows.length, 15);
    for (let r = 0; r < limit; r++) {
      const row = rows[r] || [];
      const det = mapColumns(row, DET);
      if (has(det, 'grupo', 'envio', 'courier')) return { kind: 'entregas', headerRow: r, cols: det };
      const asg = mapColumns(row, ASIG);
      if (has(asg, 'envio', 'courier', 'destPob')) return { kind: 'asignados', headerRow: r, cols: asg };
    }
    return null;
  }

  const clean = (v) => (v == null ? '' : String(v).trim());
  const courierId = (v) => {
    const t = clean(v).replace(/^0+(?=\d)/, '');
    if (!t || t === '0') return '0';
    return t;
  };
  const toInt = (v, d) => {
    const n = parseInt(String(v).replace(',', '.'), 10);
    return Number.isFinite(n) && n > 0 ? n : d;
  };

  /** Lee un libro de SheetJS. Devuelve { asignados: [], entregas: [], hojas: [] }. */
  function readWorkbook(XLSX, wb, fileName) {
    const out = { asignados: [], entregas: [], hojas: [] };
    for (const name of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: true, blankrows: false });
      const det = detectSheet(rows);
      if (!det) { out.hojas.push({ file: fileName, hoja: name, tipo: 'ignorada' }); continue; }
      const c = det.cols;
      const get = (row, k) => (k in c ? row[c[k]] : '');
      let n = 0;
      for (let r = det.headerRow + 1; r < rows.length; r++) {
        const row = rows[r];
        const envio = clean(get(row, 'envio'));
        if (!envio) continue;
        const rec = {
          envio,
          courier: courierId(get(row, 'courier')),
          servicio: servicioLabel(get(row, 'servicio')),
          bultos: toInt(get(row, 'bultos'), 1),
          destPob: clean(get(row, 'destPob')) || '(sin destino)',
          destCp: clean(get(row, 'destCp')),
          cliente: clean(get(row, 'cliente')),
          destNombre: clean(get(row, 'destNombre')),
          fecha: clean(get(row, 'fecha')),
          archivo: fileName,
          destDir: clean(get(row, 'destDir')),
        };
        if (det.kind === 'asignados') {
          rec.origPob = clean(get(row, 'origPob')) || '(sin origen)';
          rec.origCp = clean(get(row, 'origCp'));
          rec.origDir = clean(get(row, 'origDir'));
          rec.estado = clean(get(row, 'estado'));
          out.asignados.push(rec);
        } else {
          rec.grupo = clean(get(row, 'grupo'));
          rec.hora = clean(get(row, 'hora'));
          rec.receptor = clean(get(row, 'receptor'));
          const num = clean(get(row, 'numVia'));
          rec.destDir = [clean(get(row, 'tipoVia')), clean(get(row, 'nombreVia')), num && num !== '0' ? num : ''].filter(Boolean).join(' ');
          out.entregas.push(rec);
        }
        n++;
      }
      out.hojas.push({ file: fileName, hoja: name, tipo: det.kind, filas: n });
    }
    return out;
  }

  // «Lista (N).xls» de la nodriza: en realidad XML, una etiqueta por envío con los datos en atributos.
  const decX = (s) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  const decEnt = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');

  function listaRows(xml) {
    const cabecera = new Map(); // nombre de atributo -> columna
    const filas = [];
    const reItem = /<EntregasExcelResponse\b([^>]*)>/g;
    let m;
    while ((m = reItem.exec(xml))) {
      const fila = [];
      m[1].replace(/([^\s="]+)="([^"]*)"/g, (x, k, v) => {
        const nombre = decX(k);
        if (!cabecera.has(nombre)) cabecera.set(nombre, cabecera.size);
        fila[cabecera.get(nombre)] = decEnt(v);
        return '';
      });
      filas.push(fila);
    }
    return [[...cabecera.keys()], ...filas];
  }

  /** Lee los bytes de un archivo (Excel o Lista XML). */
  function readData(XLSX, data, fileName) {
    const bytes = new Uint8Array(data);
    let wb;
    if (/<ArrayOfEntregasExcelResponse/.test(new TextDecoder().decode(bytes.subarray(0, 600)))) {
      wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(listaRows(new TextDecoder().decode(bytes))), 'Lista');
    } else {
      wb = XLSX.read(bytes, { type: 'array' });
    }
    return readWorkbook(XLSX, wb, fileName);
  }

  /** Huecos entre entregas consecutivas de más de `min` minutos: [{ desde, hasta, min }]. */
  function huecos(hhmms, min = 20) {
    const m = hhmms.filter(Boolean).map((t) => [t, +t.slice(0, 2) * 60 + +t.slice(3, 5)]).sort((a, b) => a[1] - b[1]);
    const out = [];
    for (let i = 1; i < m.length; i++) {
      const d = m[i][1] - m[i - 1][1];
      if (d > min) out.push({ desde: m[i - 1][0], hasta: m[i][0], min: d });
    }
    return out;
  }

  /** '29/06/2026 9:50' (o Date) -> { hora: 9, hhmm: '09:50' } o null. */
  function parseHora(v) {
    if (v instanceof Date) return { hora: v.getHours(), hhmm: String(v.getHours()).padStart(2, '0') + ':' + String(v.getMinutes()).padStart(2, '0') };
    const m = /(\d{1,2}):(\d{2})/.exec(String(v == null ? '' : v));
    if (!m || +m[1] > 23) return null;
    return { hora: +m[1], hhmm: m[1].padStart(2, '0') + ':' + m[2] };
  }

  const bump = (map, key, by = 1) => map.set(key, (map.get(key) || 0) + by);
  const top = (map) => [...map.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'es'));

  /** Junta varias lecturas, quita duplicados por nº de envío y agrega por repartidor. */
  function aggregate(parts) {
    const asigMap = new Map();
    const entMap = new Map();
    const hojas = [];
    for (const p of parts) {
      hojas.push(...p.hojas);
      p.asignados.forEach((r) => asigMap.set(r.envio, r));
      p.entregas.forEach((r) => entMap.set(r.envio, r));
    }
    const asignados = [...asigMap.values()];
    const entregas = [...entMap.values()];

    const couriers = new Map();
    const get = (id) => {
      if (!couriers.has(id)) {
        couriers.set(id, {
          id, asignados: [], entregas: [],
          bultosAsig: 0, bultosEnt: 0,
          servAsig: new Map(), servEnt: new Map(),
          origenes: new Map(), destinos: new Map(), rutas: new Map(),
          entregadosDeAsignados: 0, horas: new Map(),
        });
      }
      return couriers.get(id);
    };

    for (const r of asignados) {
      const c = get(r.courier);
      c.asignados.push(r);
      c.bultosAsig += r.bultos;
      bump(c.servAsig, r.servicio);
      bump(c.origenes, r.origPob);
      bump(c.destinos, r.destPob);
      bump(c.rutas, r.origPob + ' → ' + r.destPob);
    }
    for (const r of entregas) {
      const a = asigMap.get(r.envio);
      if (a) { r.origPob = a.origPob; r.origDir = a.origDir; r.origCp = a.origCp; }
      const ph = parseHora(r.hora);
      r.hhmm = ph ? ph.hhmm : '';
      r.h = ph ? ph.hora : null;
      const c = get(r.courier);
      c.entregas.push(r);
      c.bultosEnt += r.bultos;
      bump(c.servEnt, r.servicio);
      if (r.h != null) bump(c.horas, String(r.h).padStart(2, '0') + ':00');
      if (!c.asignados.length) { /* destinos solo de entregas si no hay asignados */ }
      if (asigMap.has(r.envio)) c.entregadosDeAsignados++;
    }
    // Sin asignados, los destinos salen de las entregas.
    for (const c of couriers.values()) {
      if (!c.asignados.length) {
        for (const r of c.entregas) bump(c.destinos, r.destPob);
      }
    }

    const lista = [...couriers.values()]
      .map((c) => ({
        id: c.id,
        tipo: /^\d{3}$/.test(c.id) ? 'ruta' : c.id === '0' ? 'sin' : 'otro',
        asignados: c.asignados.length,
        bultosAsig: c.bultosAsig,
        entregas: c.entregas.length,
        bultosEnt: c.bultosEnt,
        entregadosDeAsignados: c.entregadosDeAsignados,
        pendientes: c.asignados.length ? c.asignados.length - c.entregadosDeAsignados : null,
        servAsig: top(c.servAsig),
        servEnt: top(c.servEnt),
        horas: [...c.horas.entries()].sort((a, b) => a[0].localeCompare(b[0])),
        primera: c.entregas.map((r) => r.hhmm).filter(Boolean).sort()[0] || '',
        ultima: c.entregas.map((r) => r.hhmm).filter(Boolean).sort().slice(-1)[0] || '',
        huecos: huecos(c.entregas.map((r) => r.hhmm)),
        origenes: top(c.origenes),
        destinos: top(c.destinos),
        rutas: top(c.rutas),
        envios: c.asignados,
        envEntregados: c.entregas,
      }))
      .sort((a, b) => {
        const rank = { ruta: 0, otro: 1, sin: 2 };
        return rank[a.tipo] - rank[b.tipo] || (/^\d+$/.test(a.id) && /^\d+$/.test(b.id) ? Number(a.id) - Number(b.id) : a.id.localeCompare(b.id));
      });

    const servTotal = new Map();
    for (const r of asignados) bump(servTotal, r.servicio);
    const horasTotal = new Map();
    for (const c of lista) for (const [k, n] of c.horas) bump(horasTotal, k, n);
    const totales = {
      horas: [...horasTotal.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      repartidores: lista.filter((c) => c.tipo === 'ruta').length,
      enRutas: lista.filter((c) => c.tipo === 'ruta').reduce((n, c) => n + c.asignados, 0),
      sinAsignar: lista.filter((c) => c.tipo === 'sin').reduce((n, c) => n + c.asignados, 0),
      otros: lista.filter((c) => c.tipo === 'otro').reduce((n, c) => n + c.asignados, 0),
      asignados: asignados.length,
      bultos: asignados.reduce((s, r) => s + r.bultos, 0),
      entregas: entregas.length,
      entregadosDeAsignados: lista.reduce((s, c) => s + c.entregadosDeAsignados, 0),
      servicios: top(servTotal),
    };
    return { couriers: lista, totales, hojas };
  }

  const api = { huecos, parseHora, norm, servicioLabel, detectSheet, readWorkbook, readData, aggregate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MRV = api;
})(typeof self !== 'undefined' ? self : this);
