/* Crypto HQ service worker (generated). */
const VERSION = "80c15acbd38f";
const SHELL = 'crypto-hq-shell-' + VERSION;
const ENVELOPE = 'crypto-hq-envelope-v2';
const PRECACHE = ["/crypto-hq/","/crypto-hq/index.html","/crypto-hq/manifest.webmanifest","/crypto-hq/fonts/mona-sans-latin-standard-normal.woff2","/crypto-hq/icons/icon-192.png","/crypto-hq/icons/icon-512.png","/crypto-hq/icons/icon.svg","/crypto-hq/assets/index-DPLohCJ1.js","/crypto-hq/assets/index-Dg0hcg63.css"];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== ENVELOPE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
function looksLikeEnvelope(text) {
  try { const o = JSON.parse(text); return o && o.v === 1 && o.alg === 'A256GCM' && typeof o.ct === 'string' && !('schema_version' in o); } catch (_) { return false; }
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/data.json')) {
    // Network first, no HTTP cache. Only a ciphertext envelope is ever stored, under a fixed key.
    e.respondWith(fetch(e.request, { cache: 'no-store' }).then(async (res) => {
      if (res.ok) {
        const text = await res.clone().text();
        if (looksLikeEnvelope(text)) {
          const c = await caches.open(ENVELOPE);
          await c.put('data.json', new Response(text, { headers: { 'content-type': 'application/json' } }));
        }
      }
      return res;
    }).catch(async () => {
      const hit = await (await caches.open(ENVELOPE)).match('data.json');
      if (!hit) return Response.error();
      return new Response(await hit.text(), { headers: { 'content-type': 'application/json', 'x-crypto-hq-cached': '1' } });
    }));
    return;
  }
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(async () => (await caches.match("/crypto-hq/index.html")) || Response.error()));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
