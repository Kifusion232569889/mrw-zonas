/* Extrae CP, calle y número del DESTINATARIO a partir del texto OCR de una etiqueta. Navegador (global MRVEtiqueta) y Node. */
(function (root) {
  'use strict';

  const TIPO = '(?:C\\/|C\\.|C(?=\\s)|CL\\.?|CALLE|CARRER|CRER\\.?|AV\\.?|AVDA\\.?|AVD\\.?|AVINGUDA|AVENIDA|PZ\\.?|PZA\\.?|PL\\.?|PLAZA|PLACA|PLAÇA|PS\\.?|PG\\.?|PASSEIG|PASEO|PSO\\.?|CTRA\\.?|CARRETERA|RBLA\\.?|RAMBLA|PJ\\.?|PASSATGE|PASAJE|TRAV\\.?|TRAVESSERA|RONDA|CAMI|CAMINO|VIA|GV|URB\\.?|POL\\.?)';
  const RE_TIPO = new RegExp('^' + TIPO + '(?![A-ZÀ-Ú])\\s*', 'i');
  const RE_REMITENTE = /^\s*(REMITENTE|REMIT\.?|REM\.?|FROM|EXPEDIDOR|ORIGEN)\b\s*:?/i;
  // Bloques que cortan el del destinatario (cliente que paga, observaciones, datos de venta).
  const RE_OTRO = /^\s*(CLIENTE|OBSERVACIONES|OPERACI[OÓ]N DE VENTA)\b/i;
  const RE_DESTINATARIO = /^\s*(DOMICILIO|DESTINATARIO|DESTINATARI|DEST\.?|DESTINO|ENTREGAR\s+A|ENTREGA|CONSIGNEE|SHIP\s+TO|PARA|TO)\b\s*:?/i;
  // Piso / puerta / escalera al final de la línea: no son parte del número de portal.
  const RE_PISO = /[,\s]+(?:PISO|PT\.?\s*\d|PTA\.?|PUERTA|PORTA|ESC\.?|ESCALERA|ESCALA|BAJOS?|BXS?|ATICO|ÁTICO|ENTLO\.?|ENTRESUELO|PRAL\.?|1[ºª°]|2[ºª°]|3[ºª°]|4[ºª°]|5[ºª°]|6[ºª°]|7[ºª°]|8[ºª°]|9[ºª°]).*$/i;

  /** Corrige confusiones típicas de OCR dentro de un token que parece CP (0 por O, 8 por B, 1 por I/l).
   *  Cualquier CP español (provincias 01–52): los de fuera de las zonas se muestran como «Fuera de zona». */
  function reparaCP(tok) {
    if (!/^[0-5O][\dOIlB]{4}$/.test(tok) || !/\d/.test(tok)) return null;
    const cp = tok.replace(/[Oo]/g, '0').replace(/B/g, '8').replace(/[Il]/g, '1');
    const prov = +cp.slice(0, 2);
    return prov >= 1 && prov <= 52 ? cp : null;
  }

  function buscaCP(linea) {
    const re = /(?:^|[^\dA-Za-z])([0-5O][\dOIlB]{4})(?![\dA-Za-z])/g;
    let m;
    while ((m = re.exec(linea))) { const cp = reparaCP(m[1]); if (cp) return cp; }
    return null;
  }

  // ---- Destino para «Cómo llegar»: Google necesita tipo de vía, número y población ----
  const VIA = { CL: 'Carrer', C: 'Carrer', 'C/': 'Carrer', AV: 'Avinguda', AVDA: 'Avinguda', PZ: 'Plaça', PL: 'Plaça', PS: 'Passeig', PG: 'Passeig', CR: 'Carretera', CTRA: 'Carretera', PJ: 'Passatge', RBLA: 'Rambla', CM: 'Camí', TR: 'Travessera', RD: 'Ronda' };
  const OTRA_VIA = '(?:CALLE|CARRER|CL\\.?|C\\/|AV\\.?|AVDA\\.?|AVINGUDA|AVENIDA|PG\\.?|PS\\.?|PASSEIG|PASEO|RBLA\\.?|RAMBLA|RONDA|CTRA\\.?|CARRETERA|CARRERA|PL\\.?|PLAZA|PLAÇA|PLACA|PASSATGE|PASAJE|CAM[IÍ]|CAMINO|URB\\.?|URBANIZACI[OÓ]N)';

  /** «CALLE AV.DE SITGES, 32 - URB. X 0» → «AV.DE SITGES 32». */
  function limpiaVia(dir) {
    let t = String(dir || '').split(/\s*[|¦[\]]\s*/).sort((a, b) => b.length - a.length)[0] || '';
    t = t.replace(/\s+/g, ' ').replace(/-\s*\d{5}\s*-.*$/, '').replace(/\s+0$/, '').trim();
    // la lista antepone «CALLE» (y a veces «PG») a direcciones que ya traen su tipo de vía
    const doble = new RegExp('^(?:CALLE|CL\\.?|PG)\\s+(?=' + OTRA_VIA + '(?![A-ZÀ-Ú]))', 'i');
    while (doble.test(t)) t = t.replace(doble, '');
    t = t.replace(/^(?:CALLE|CL\.?)\s+(?=C\/|C\s)/i, '').replace(/^STREET\.\s*/i, '').replace(/^(\S+)\s+\1(?=\s)/i, '$1');
    t = t.replace(/^C(\/|\s)\s*/i, 'C/ ');
    t = t.replace(/\s*\bN[ÚU]M(?:ERO)?\b\.?/i, '').replace(/\s+N[ºº°]?\.?\s+(?=\d)/i, ' ');
    // cortar en el número de portal: primer número tras un nombre que no sea parte de la calle («11 DE SETEMBRE»)
    const re = /([A-Za-zÀ-ú'’.)])(?:\s*,\s*|\s+)([1-9]\d{0,3})(?!\d)(?!\s*(?:DE|D')(?![A-Za-zÀ-ú]))/gi;
    const m = re.exec(t);
    if (m) t = t.slice(0, m.index + 1) + ' ' + m[2];
    t = t.replace(/\bS\s*\/\s*N\b.*$/i, '').replace(/[,\s]+0?$/, '').trim();
    return t.replace(/^C\/\s*/i, 'Carrer ').replace(/^([A-Z]{2,4}\b)\.?\s*/i, (x, v) => (VIA[v.toUpperCase()] ? VIA[v.toUpperCase()] + ' ' : x));
  }

  /** «GRANADA,LA» → «LA GRANADA»; quita paréntesis. */
  function limpiaPob(pob) {
    const t = String(pob || '').replace(/\s*(?:&#)?\b039\b;?\s*/g, "'").replace(/\(.*$/, '').replace(/\s+/g, ' ').trim();
    return t.replace(/^(.*?)\s*,\s*(EL|LA|LES|ELS|L')$/i, '$2 $1').replace(/[,\s.-]+$/, '');
  }

  /** Texto de destino para Google Maps. Sin calle devuelve '': nunca se manda solo el código postal. */
  function destino(dir, cp, pob) {
    const via = limpiaVia(dir);
    if (!/[A-Za-zÀ-ú]{2}/.test(via)) return '';
    return [via, [cp, limpiaPob(pob)].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  }

  /** Población escrita junto al CP en la etiqueta («08800 VILANOVA»). */
  function pobDe(lineas, cp) {
    for (const l of lineas) {
      if (!cp || buscaCP(l) !== cp) continue;
      const m = l.match(/[\dO]{5}[\s\-–]+([A-Za-zÀ-ú][A-Za-zÀ-ú'’.\- ]{2,})/);
      if (m) return m[1].trim();
    }
    return '';
  }

  /** Línea → { calle, num } o null. Exige tipo de vía al principio. */
  function parseLinea(linea) {
    // El OCR junta columnas con "|" o "[": se prueba cada trozo por separado.
    const trozos = linea.split(/\s*[|¦[\]]\s*/).filter(Boolean);
    if (trozos.length > 1) {
      for (const tr of trozos) { const r = parseLinea(tr); if (r) return r; }
      return null;
    }
    let t = linea.replace(/\s+/g, ' ').trim();
    let mt = t.match(RE_TIPO);
    // basura de 1-2 caracteres delante ("7 C CARLES BUIGAS 62")
    if (!mt && /^\S{1,2}\s/.test(t)) { t = t.replace(/^\S{1,2}\s+/, ''); mt = t.match(RE_TIPO); }
    if (!mt) return null;
    t = t.slice(mt[0].length).replace(RE_PISO, '').trim();
    if (/(?:^|[\s,])S\s*\/?\s*N\.?$/i.test(t)) {
      const nombre = t.replace(/[,\s]*S\s*\/?\s*N\.?$/i, '').trim();
      return nombre.length >= 2 ? { calle: nombre, num: '' } : null;
    }
    const m = t.match(/^(.*?)[,\s]+(?:N[ºO°.]*\s*)?(\d{1,4})\s*(?:[-\/]\s*\d{1,4})?\s*[A-Za-z]?(?:\s+\d{1,3}[ºª°A-Za-z]?){0,3}$/)
      // si sigue texto de otra columna detrás, vale el primer número tras el nombre
      || t.match(/^(.*?)[,\s]+(?:N[ºO°.]*\s*)?(\d{1,4})(?!\d)/);
    if (!m) return null;
    const nombre = m[1].replace(/[,.\s]+$/, '').trim();
    if (!/[A-Za-zÀ-ú]{2}/.test(nombre)) return null;
    return { calle: nombre, num: m[2] };
  }

  /** Separa líneas en bloques destinatario / remitente / sin marca según los rótulos. */
  function segmenta(lineas) {
    const dest = [], rem = [], libre = [];
    let modo = 'libre', hayDest = false;
    for (const l of lineas) {
      if (RE_REMITENTE.test(l)) { modo = 'rem'; rem.push(l.replace(RE_REMITENTE, '')); continue; }
      if (RE_OTRO.test(l)) { modo = 'otro'; continue; }
      if (RE_DESTINATARIO.test(l)) { modo = 'dest'; hayDest = true; dest.push(l.replace(RE_DESTINATARIO, '')); continue; }
      (modo === 'dest' ? dest : modo === 'rem' ? rem : libre).push(l);
      // el bloque remitente termina en su línea de CP (si no hay rótulo de destinatario)
      if (modo === 'rem' && buscaCP(l)) modo = 'libre';
    }
    return { dest, rem, libre, hayDest };
  }

  /**
   * texto OCR → { cp, calle, num, fuente, dudoso, motivo, candidatos }
   * fuente: 'destinatario' (hay rótulo) | 'sin-rotulo' (se descartó remitente) | 'todo'
   * dudoso = true si falta algún dato o hay varias direcciones distintas: la app debe pedir corrección.
   */
  function parseEtiqueta(texto) {
    const lineas = String(texto == null ? '' : texto).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const seg = segmenta(lineas);
    let pool, fuente;
    if (seg.hayDest && seg.dest.length) { pool = seg.dest; fuente = 'destinatario'; }
    else if (seg.rem.length && seg.libre.length) { pool = seg.libre; fuente = 'sin-rotulo'; }
    else { pool = lineas; fuente = 'todo'; }

    const candidatos = [];
    for (let i = 0; i < pool.length; i++) {
      const a = parseLinea(pool[i]);
      if (!a) continue;
      // CP: misma línea, o la siguiente / anterior (formato "08800 VILANOVA")
      const cp = buscaCP(pool[i]) || buscaCP(pool[i + 1] || '') || buscaCP(pool[i - 1] || '') || '';
      candidatos.push({ cp, calle: a.calle, num: a.num, linea: pool[i] });
    }
    // Sin tipo de vía (etiquetas tipo Würth: «JOAN TORRELLA I URPINA 25» encima de «08758-CERVELLO»):
    // vale la línea justo encima del CP si es «nombre + número» y no es teléfono, pedido ni albarán.
    if (!candidatos.length) {
      for (let i = 1; i < pool.length; i++) {
        const cp = buscaCP(pool[i]);
        if (!cp) continue;
        for (const j of [i - 1, i - 2]) {
          const l = pool[j] || '';
          if (/tel|pedido|albar|cliente|bulto|att|s\.?l\.?$|s\.?a\.?$/i.test(l) || buscaCP(l)) continue;
          // número al final de la línea (el OCR puede leer una «I» del nombre como «1»); si no, el primero
          const m = l.match(/^([A-Za-zÀ-ú][A-Za-zÀ-ú0-9'·.\- ]{3,}?)[,\s]+(\d{1,4})\s*$/) ||
            l.match(/^([A-Za-zÀ-ú][A-Za-zÀ-ú'·.\- ]{3,}?)[,\s]+(\d{1,4})(?!\d)/);
          if (m) { candidatos.push({ cp, calle: m[1].trim(), num: m[2], linea: l }); break; }
        }
        if (candidatos.length) break;
      }
    }
    // CP suelto si ninguna línea de calle lo trae
    const cpSuelto = pool.map(buscaCP).find(Boolean) || '';
    const elegido = candidatos[0] || { cp: cpSuelto, calle: '', num: '', linea: '' };
    if (!elegido.cp) elegido.cp = cpSuelto;

    const distintos = new Set(candidatos.map((c) => (c.calle + '|' + c.num).toUpperCase())).size;
    const motivos = [];
    if (!elegido.cp) motivos.push('sin CP');
    if (!elegido.calle) motivos.push('sin calle');
    if (elegido.calle && !elegido.num) motivos.push('sin número');
    if (distintos > 1) motivos.push('varias direcciones');
    const pob = pobDe(pool, elegido.cp);
    // con calle: la línea original (conserva el tipo de vía); sin calle: solo CP y población
    const via = elegido.calle ? limpiaVia(elegido.linea.replace(/(?:^|\s)[0-5O]\d{4}(?!\d).*$/, '')) : '';
    const dest = via || elegido.cp ? destino(via, elegido.cp, pob) : '';
    return {
      cp: elegido.cp, calle: elegido.calle, num: elegido.num, pob, destino: dest, fuente,
      dudoso: motivos.length > 0, motivo: motivos.join(', '), candidatos,
    };
  }

  const api = { parseEtiqueta, parseLinea, buscaCP, destino };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MRVEtiqueta = api;
})(typeof self !== 'undefined' ? self : this);
