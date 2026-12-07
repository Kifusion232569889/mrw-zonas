/* Motor OCR local (Tesseract.js empaquetado en ./ocr/). Define window.MRV_OCR(file) → Promise<texto>. Se carga bajo demanda. */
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

  // Reduce la foto (lado largo 1800 px) y la pasa a gris: más rápido y suele leer mejor.
  async function preparar(file) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d');
    g.filter = 'grayscale(1) contrast(1.3)';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return c;
  }

  window.MRV_OCR = async function (file) {
    const [w, img] = await Promise.all([obtenerWorker(), preparar(file)]);
    const r = await w.recognize(img);
    return r.data.text;
  };
})();
