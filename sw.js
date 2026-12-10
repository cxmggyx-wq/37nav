// 37°NAV — PWA Service Worker（核心静态资源 SWR 零延迟秒开 + 媒体离线缓存）
const CORE_CACHE = '37nav-core-v3';
const MEDIA_CACHE = '37nav-media-v1';
const MAX_MEDIA_ENTRIES = 48;

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './newtab.css',
  './newtab.js',
  './icons/favicon.svg',
  './icons/icon48.png',
  './icons/icon128.png',
  './css/layout.css',
  './css/components.css',
  './css/zen.css',
  './css/panels.css',
  './css/quicktools.css',
  './css/animations.css',
  './css/enhancements.css',
  './css/rainbow-dock.css',
  './css/modals.css',
  './css/atom-layout.css',
  './css/unified-windows.css',
  './css/responsive.css',
];

const MEDIA_HOST_ALLOW = new Set([
  'images.unsplash.com',
  'cdn.simpleicons.org',
  'fonts.gstatic.com',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CORE_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k.startsWith('37nav-') && k !== CORE_CACHE && k !== MEDIA_CACHE)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

async function trimMediaCache() {
  const cache = await caches.open(MEDIA_CACHE);
  const keys = await cache.keys();
  if (keys.length > MAX_MEDIA_ENTRIES) {
    const excess = keys.slice(0, keys.length - MAX_MEDIA_ENTRIES);
    await Promise.all(excess.map((req) => cache.delete(req)));
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CORE_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const networkPromise = fetch(request).then((res) => {
    if (res && res.ok && res.type === 'basic') {
      cache.put(request, res.clone()).catch(() => {});
    }
    return res;
  }).catch(() => null);

  if (cached) return cached;
  const fresh = await networkPromise;
  if (fresh) return fresh;
  if (request.mode === 'navigate') {
    const fallback = await cache.match('./index.html');
    if (fallback) return fallback;
  }
  return new Response('Offline', { status: 503, statusText: 'Offline' });
}

async function cacheFirstMedia(request) {
  const cache = await caches.open(MEDIA_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const res = await fetch(request);
    if (res && (res.ok || res.type === 'opaque')) {
      cache.put(request, res.clone()).then(() => trimMediaCache()).catch(() => {});
    }
    return res;
  } catch {
    return new Response('', { status: 504 });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try { url = new URL(request.url); } catch { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // 同源静态资源：Stale-While-Revalidate 秒开且自动后台更新（跳过 /api/ 动态接口与 sw.js）
  if (url.origin === self.location.origin) {
    if (url.pathname.endsWith('/sw.js') || url.pathname.startsWith('/api/')) return;
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  // 允许离线的外部壁纸/图标/字体文件：Cache-First
  if (MEDIA_HOST_ALLOW.has(url.hostname)) {
    event.respondWith(cacheFirstMedia(request));
  }
});
