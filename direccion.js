/* Normalización de direcciones y búsqueda de zona. Navegador (global MRVDir) y Node (module.exports). */
(function (root) {
  'use strict';

  // Tipos de vía y palabras vacías que no ayudan a identificar la calle.
  const TIPOS = new Set(('CL C CALLE CARRER CARRE CR CAR AV AVD AVDA AVENIDA AVINGUDA AVGDA PZ PL PLZ PLAZA PLACA PLAÇA ' +
    'PS PG PASSEIG PASEO PSO CTRA CR CARRETERA RBLA RB RAMBLA PJ PSJE PTGE PASSATGE PASAJE TR TRAV TRAVESSERA TRAVESIA ' +
    'RD RONDA CM CAMI CAMINO UR URB URBANITZACIO URBANIZACION DS DISEMINADO POL POLIGON POLIGONO PI ' +
    'BO BARRI BARRIO VIA VI GV GRAN CJ CALLEJON PROL PROLONGACION PQ PARC PARQUE ED EDIFICI MS MAS').split(' '));
  const VACIAS = new Set('DE DEL DELS LA LES EL ELS L D LO LOS LAS A I Y N NUM NO'.split(' '));

  function plano(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toUpperCase()
      .replace(/Ç/g, 'C').replace(/·/g, '')
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim();
  }

  /** "CL COMA (LA)" / "Carrer de la Coma" / "C/ La Coma" → "COMA" */
  function normCalle(s) {
    let t = plano(s).split(' ').filter(Boolean);
    // quitar tipos de vía al principio (puede haber varios: "CALLE CARRER ...")
    while (t.length > 1 && TIPOS.has(t[0])) t.shift();
    t = t.filter((w) => !VACIAS.has(w));
    return t.join(' ');
  }

  const normCP = (cp) => {
    const d = String(cp == null ? '' : cp).replace(/\D/g, '');
    return d ? d.padStart(5, '0').slice(-5) : '';
  };

  // Similitud por bigramas (Dice), para nombres mal escritos o abreviados.
  function bigramas(s) { const b = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); b.set(k, (b.get(k) || 0) + 1); } return b; }
  function dice(a, b) {
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return 0;
    const A = bigramas(a), B = bigramas(b); let n = 0;
    for (const [k, v] of A) n += Math.min(v, B.get(k) || 0);
    return (2 * n) / (a.length - 1 + b.length - 1);
  }

  /**
   * Busca la zona. db = { calles: { "CP|CALLE": entrada }, cps: { CP: [[zona, n], ...] } }
   * entrada = "716"  (toda la calle en una zona)  o  [["716",[1,3,5]],["764",[2,4]]]  (varias zonas, por número)
   * Devuelve { zona, calle, cp, exacta, aprox, motivo } o null.
   */
  function buscar(db, addr) {
    const cp = normCP(addr.cp);
    const calle = normCalle(addr.calle);
    const num = parseInt(String(addr.num || '').replace(/\D/g, ''), 10);
    let clave = null, puntuacion = 0;

    if (calle) {
      if (cp && db.calles[cp + '|' + calle]) { clave = cp + '|' + calle; puntuacion = 1; }
      else {
        // búsqueda aproximada: mismo CP primero; si no hay CP, en todas
        for (const k of Object.keys(db.calles)) {
          const [kcp, kcalle] = k.split('|');
          if (cp && kcp !== cp) continue;
          let s = dice(calle, kcalle);
          // una contiene a la otra como palabras completas (ej. "MACIA" ⊂ "FRANCESC MACIA"); nunca con nombres cortos
          const corto = calle.length <= kcalle.length ? calle : kcalle, largo = corto === calle ? kcalle : calle;
          if (corto.length >= 5 && (' ' + largo + ' ').includes(' ' + corto + ' ')) s = Math.max(s, 0.8);
          if (s > puntuacion) { puntuacion = s; clave = k; }
        }
        if (puntuacion < 0.6) clave = null;
      }
    }

    if (clave) {
      const e = db.calles[clave];
      const [kcp, kcalle] = clave.split('|');
      if (typeof e === 'string') return { zona: e, cp: kcp, calle: kcalle, exacta: puntuacion === 1, aprox: puntuacion < 1 };
      // calle repartida entre zonas: número más cercano (preferencia misma paridad)
      if (Number.isFinite(num)) {
        let best = null, dist = Infinity;
        for (const [z, nums] of e) for (const n of nums) {
          const d = Math.abs(n - num) + ((n % 2) !== (num % 2) ? 0.5 : 0);
          if (d < dist) { dist = d; best = z; }
        }
        return { zona: best, cp: kcp, calle: kcalle, exacta: puntuacion === 1 && dist === 0, aprox: puntuacion < 1 || dist > 0 };
      }
      const z = e.slice().sort((a, b) => b[1].length - a[1].length)[0][0];
      return { zona: z, cp: kcp, calle: kcalle, aprox: true, motivo: 'Calle en varias zonas: indica el número' };
    }

    if (cp && db.cps[cp]) {
      const lista = db.cps[cp];
      const total = lista.reduce((s, x) => s + x[1], 0);
      const [z, n] = lista[0];
      return { zona: z, cp, calle: '', aprox: true, motivo: 'Calle no encontrada: zona más habitual del CP (' + Math.round((100 * n) / total) + '%)' };
    }
    return null;
  }

  /** Calle de la tabla (del CP leído) escrita en el texto OCR sin «Calle/Av.» reconocible. → { calle, num } o null.
   *  Exige número en la línea: así un nombre de persona que coincide con una calle no cuenta. */
  function calleEnTexto(db, cp, texto) {
    const c = normCP(cp);
    if (!c) return null;
    const claves = Object.keys(db.calles).filter((k) => k.startsWith(c + '|'));
    let mejor = null, nota = 0.8;
    for (const linea of String(texto || '').split(/\n/)) {
      const m = linea.match(/^(\D{5,}?)[,\s]+(\d{1,4})(?!\d)/);
      if (!m || linea.includes(c) || /tel|pedido|albar|cliente|bulto/i.test(linea)) continue;
      const nombre = normCalle(m[1]);
      if (nombre.length < 5) continue;
      for (const k of claves) {
        const s = dice(nombre, k.slice(6));
        if (s >= nota && (!mejor || s > nota)) { nota = s; mejor = { calle: (db.nombres && db.nombres[k]) || k.slice(6), num: m[2] }; }
      }
    }
    return mejor;
  }

  /** Lista de calles para autocompletar (por CP si se da). */
  function sugerencias(db, cp, texto, max) {
    const c = normCP(cp), t = normCalle(texto);
    if (!t) return [];
    const out = [];
    for (const k of Object.keys(db.calles)) {
      const [kcp, kcalle] = k.split('|');
      if (c && kcp !== c) continue;
      if (kcalle.startsWith(t) || kcalle.includes(' ' + t)) out.push(k);
      if (out.length >= (max || 8)) break;
    }
    return out.map((k) => ({ cp: k.split('|')[0], calle: (db.nombres && db.nombres[k]) || k.split('|')[1] }));
  }

  const api = { plano, normCalle, normCP, dice, buscar, sugerencias, calleEnTexto };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MRVDir = api;
})(typeof self !== 'undefined' ? self : this);
