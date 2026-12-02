import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';

/**
 * Emits sw.js with a precache list of the hashed app shell.
 * data.json is never precached; the SW handles it network-first (no HTTP cache) and stores only the ciphertext envelope.
 * The stored copy is served only when the network fails, marked with an x-crypto-hq-cached header so the live refresh
 * loop never mistakes it for a fresh read. SW_REV is mixed into the version so SW logic changes always roll out.
 */
const SW_REV = 'r2-live-refresh';
function serviceWorker(base: string): Plugin {
  return {
    name: 'crypto-hq-sw',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const assets = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const shell = [base, `${base}index.html`, `${base}manifest.webmanifest`, `${base}fonts/mona-sans-latin-standard-normal.woff2`,
        `${base}icons/icon-192.png`, `${base}icons/icon-512.png`, `${base}icons/icon.svg`, ...assets.map((f) => `${base}${f}`)];
      const version = createHash('sha256').update(`${SW_REV}|${assets.sort().join('|')}`).digest('hex').slice(0, 12);
      const source = `/* Crypto HQ service worker (generated). */
const VERSION = ${JSON.stringify(version)};
const SHELL = 'crypto-hq-shell-' + VERSION;
const ENVELOPE = 'crypto-hq-envelope-v2';
const PRECACHE = ${JSON.stringify(shell)};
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
    e.respondWith(fetch(e.request).catch(async () => (await caches.match(${JSON.stringify(`${base}index.html`)})) || Response.error()));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
`;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

const BASE = '/crypto-hq/';

export default defineConfig({
  base: BASE,
  plugins: [react(), serviceWorker(BASE)],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
  },
  server: { port: 5173 },
  preview: { port: 4317, strictPort: true },
});
