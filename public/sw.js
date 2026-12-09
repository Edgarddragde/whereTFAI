const VERSION = 'v1';
const APP = `app-${VERSION}`;
const TILES = `tiles-${VERSION}`;
const TILE_HOST = 'tiles.openfreemap.org';
const TILE_LIMIT = 800;
const STYLES = [`https://${TILE_HOST}/styles/positron`, `https://${TILE_HOST}/styles/dark`];

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (![APP, TILES].includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

const isFresh = url => /\/styles\/|\/planet$|\/natural_earth\/[^/]+$/.test(url.pathname);

async function cacheFirst(cacheName, req) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function networkFirst(cacheName, req, timeoutMs) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req, { ignoreVary: true, ignoreSearch: req.mode === 'navigate' });
  const live = fetch(req).then(res => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
  if (!cached) return live;
  live.catch(() => {});
  const timer = new Promise(resolve => setTimeout(() => resolve(cached), timeoutMs));
  return Promise.race([live.catch(() => cached), timer]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.host === TILE_HOST) {
    e.respondWith(isFresh(url) ? networkFirst(TILES, req, 3000) : cacheFirst(TILES, req));
  } else if (url.origin === self.location.origin) {
    e.respondWith(url.pathname.includes('/assets/') ? cacheFirst(APP, req) : networkFirst(APP, req, 3000));
  }
});

async function addAll(cacheName, urls) {
  const cache = await caches.open(cacheName);
  await Promise.all(urls.map(async u => {
    try {
      if (await cache.match(u, { ignoreVary: true })) return;
      const res = await fetch(u);
      if (res.ok) await cache.put(u, res);
    } catch { }
  }));
}

function tilesFor([w, s, e, n], template, zooms) {
  const out = [];
  const pad = 0.01;
  for (const z of zooms) {
    const k = 2 ** z;
    const x = lon => Math.floor(((lon + 180) / 360) * k);
    const y = lat => {
      const r = (lat * Math.PI) / 180;
      return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * k);
    };
    for (let tx = x(w - pad); tx <= x(e + pad); tx++) {
      for (let ty = y(n + pad); ty <= y(s - pad); ty++) {
        out.push(template.replace('{z}', z).replace('{x}', tx).replace('{y}', ty));
      }
    }
  }
  return out;
}

async function warmBasemap(bounds) {
  const urls = [...STYLES];
  for (const styleUrl of STYLES) {
    try {
      const style = await (await fetch(styleUrl)).json();
      if (style.sprite) for (const ext of ['.json', '.png', '@2x.json', '@2x.png']) urls.push(style.sprite + ext);
      const fonts = new Set(['Noto Sans Regular']);
      for (const l of style.layers) {
        const f = l.layout?.['text-font'];
        if (Array.isArray(f) && f.every(x => typeof x === 'string')) fonts.add(f.join(','));
      }
      for (const f of fonts) {
        for (const range of ['0-255', '256-511']) {
          urls.push(style.glyphs.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', range));
        }
      }
      for (const src of Object.values(style.sources)) {
        if (src.type !== 'vector' || !src.url) continue;
        urls.push(src.url);
        const tj = await (await fetch(src.url)).json();
        if (bounds && tj.tiles?.[0]) urls.push(...tilesFor(bounds, tj.tiles[0], [13, 14]));
      }
    } catch { }
  }
  await addAll(TILES, [...new Set(urls)]);
}

async function trim() {
  const cache = await caches.open(TILES);
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - TILE_LIMIT))) await cache.delete(k);
}

self.addEventListener('message', e => {
  if (e.data?.type !== 'warm') return;
  e.waitUntil((async () => {
    const own = (e.data.urls || []).filter(u => u.startsWith(self.location.origin));
    await addAll(APP, own);
    await warmBasemap(e.data.bounds);
    await trim();
    e.source?.postMessage({ type: 'warmed' });
  })());
});
