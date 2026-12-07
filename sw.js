// 2026-12-07T11:39:11.363Z
const C = 'mrv-zonas-1796643551366';
self.addEventListener('install', (e) => e.waitUntil(caches.open(C).then((c) => c.addAll(["./","index.html","direccion.js","etiqueta.js","ocr.js","envios.js","core.js","xlsx.js","colores.js","db.js","ocr/tesseract.min.js","ocr/worker.min.js","ocr/spa.traineddata.gz","ocr/tesseract-core-simd-lstm.wasm.js","ocr/tesseract-core-lstm.wasm.js","icon.svg","manifest.webmanifest"])).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))));
