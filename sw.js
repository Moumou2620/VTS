// Gør at appen virker uden net. Hæv VERSION, hver gang filerne ændres.
const VERSION = 'vts-v5';
const FILER = ['./', 'index.html', 'styles.css', 'regler.js', 'pdf.js', 'api.js', 'billeder.js', 'synk.js', 'konto.js', 'kontor.js', 'beskeder.js', 'app.js', 'manifest.json',
  'icons/logo.png', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(FILER.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('vts-') && n !== VERSION).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Mangler en fil i lageret (fx fordi en anden app på samme adresse har ryddet op), hentes og gemmes den igen.
  e.respondWith(caches.open(VERSION).then(async c => {
    const gemt = await c.match(e.request, { ignoreSearch: true });
    if (gemt) return gemt;
    const svar = await fetch(e.request);
    if (svar.ok) c.put(e.request, svar.clone());
    return svar;
  }));
});
// Appen beder om et tjek ved hver start
self.addEventListener('message', e => {
  if (e.data === 'tjek') e.waitUntil(caches.open(VERSION).then(async c => {
    for (const f of FILER) if (!await c.match(f)) await c.add(f).catch(() => {});
  }));
});
