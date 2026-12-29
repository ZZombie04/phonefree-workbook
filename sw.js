/* 쪽 그림은 한 번 받으면 다시 받지 않고, 나머지는 늘 새것을 먼저 찾는다 */
const PAGES = 'pw-pages-c71c3930', SHELL = 'pw-shell-1';
const CORE = ['./', 'app.css', 'fonts.css', 'data.js', 'curl.js', 'ink.js', 'app.js', 'fonts/m.woff2', 'fonts/b.woff2', 'fonts/s.woff2', 'assets/icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('pw-') && n !== PAGES && n !== SHELL).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.includes('/pages/')) {
    e.respondWith(caches.open(PAGES).then(async c => {
      const hit = await c.match(e.request); if (hit) return hit;
      const r = await fetch(e.request); if (r.ok && r.status === 200) c.put(e.request, r.clone()); return r;
    }));
    return;
  }
  e.respondWith(fetch(e.request).then(r => { if (r.ok && r.status === 200) { const k = r.clone(); caches.open(SHELL).then(c => c.put(e.request.mode === 'navigate' ? './' : e.request, k)); } return r; })
    .catch(() => caches.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })));
});
