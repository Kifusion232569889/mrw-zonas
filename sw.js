// 2026-12-07T10:19:06.225Z
const C = 'mrv-zonas-1796638746230';
self.addEventListener('install', (e) => e.waitUntil(caches.open(C).then((c) => c.addAll(["./","index.html","direccion.js","etiqueta.js","ocr.js","colores.js","db.js","ocr/tesseract.min.js","ocr/worker.min.js","ocr/tesseract-core-simd.wasm.js","ocr/tesseract-core.wasm.js","ocr/spa.traineddata.gz","icon.svg","manifest.webmanifest"])).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))));
