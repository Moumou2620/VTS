// Gør at appen virker uden net. Hæv VERSION, hver gang filerne ændres.
const VERSION = 'vts-v11';
const FILER = ['./', 'index.html', 'kontor.html', 'kontor.json', 'kontor-tjek.js', 'styles.css', 'regler.js', 'pdf.js', 'api.js', 'billeder.js', 'synk.js', 'konto.js', 'kontor.js', 'overblik.js', 'beskeder.js', 'notifikationer.js', 'app.js', 'manifest.json',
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
// Notifikationer
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.titel || 'VTS', { body: d.tekst || 'Åbn VTS for at se mere.', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', lang: 'da', data: d.link || '' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const link = /^#(samtale|seddel)=[0-9a-f-]{36}$/i.test(e.notification.data) ? e.notification.data : '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async v => {
    const c = v.find(x => x.url.startsWith(self.registration.scope));
    if (!c) return self.clients.openWindow('./index.html' + link);
    await c.focus().catch(() => {});
    c.postMessage({ aabn: link });
  }));
});
