/* Motor OCR local (Tesseract.js empaquetado en ./ocr/).
   window.MRV_OCR(fuente) → Promise<texto>; fuente = File/Blob (foto) o canvas (fotograma de la cámara).
   window.MRV_OCR_listo() → Promise que resuelve cuando el motor está cargado (para precargarlo). */
(function () {
  'use strict';
  let workerP = null;

  function cargaScript(src) {
    return new Promise((ok, ko) => {
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => ko(new Error('No carga ' + src));
      document.head.append(s);
    });
  }

  function obtenerWorker() {
    if (!workerP) {
      workerP = (async () => {
        if (!window.Tesseract) await cargaScript('ocr/tesseract.min.js');
        // oem 1 = solo LSTM: usa ocr/tesseract-core[-simd]-lstm.wasm.js
        return window.Tesseract.createWorker('spa', 1, {
          workerPath: 'ocr/worker.min.js',
          corePath: 'ocr/',
          langPath: 'ocr/',
          gzip: true,
        });
      })().catch((e) => { workerP = null; throw e; });
    }
    return workerP;
  }

  // Lleva la imagen a ~1600 px de lado largo (reduce fotos grandes; amplía hasta x2 recortes pequeños,
  // para leer letra pequeña con el móvil más lejos) y la pasa a gris con más contraste.
  // giro = 0 | 90 | 270 (grados, sentido horario): etiquetas pegadas de lado.
  async function preparar(src, lado, giro) {
    const img = src instanceof HTMLCanvasElement ? src : await createImageBitmap(src);
    const k = Math.min(2, (lado || 1600) / Math.max(img.width, img.height));
    const w = Math.round(img.width * k), h = Math.round(img.height * k), lado90 = giro === 90 || giro === 270;
    const c = document.createElement('canvas');
    c.width = lado90 ? h : w; c.height = lado90 ? w : h;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.filter = 'grayscale(1) contrast(1.4)';
    if (giro) { g.translate(c.width / 2, c.height / 2); g.rotate((giro * Math.PI) / 180); g.translate(-w / 2, -h / 2); }
    g.drawImage(img, 0, 0, w, h);
    return c;
  }

  window.MRV_OCR_listo = obtenerWorker;
  // lado = tamaño del lado largo para el OCR (la foto fija usa más resolución que el vídeo).
  window.MRV_OCR = async function (src, lado, giro) {
    const [w, img] = await Promise.all([obtenerWorker(), preparar(src, lado, giro)]);
    const r = await w.recognize(img);
    return r.data.text;
  };
})();
