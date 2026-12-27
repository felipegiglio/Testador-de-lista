// Guarda só os arquivos do aplicativo, nunca as listas. Busca a versão nova primeiro.
const V = 'testador-v1', A = ['./', 'index.html', 'estilo.css', 'app.js', 'nucleo.js', 'manifest.webmanifest', 'icones/192.png', 'icones/512.png', 'icones/180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(A)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('testador-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), r = new URL('./', self.location);
  if (e.request.method !== 'GET' || u.origin !== r.origin || !A.some(a => new URL(a, r).pathname === u.pathname)) return;
  e.respondWith(fetch(e.request).then(x => { if (x.ok) { const c = x.clone(); e.waitUntil(caches.open(V).then(k => k.put(e.request, c))); } return x; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
