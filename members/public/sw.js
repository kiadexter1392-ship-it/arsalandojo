/* Scope-aware offline-capable service worker for the Arslan Dojo members portal.
 * Security rule: NEVER cache private/authenticated API payloads, session routes, or user binaries.
 */
'use strict';

const SCOPE_URL = new URL(self.registration.scope);
const CACHE_VERSION = 'v22';
const CACHE_NAME = 'arslan-dojo-member-' + CACHE_VERSION + '-' + SCOPE_URL.pathname;

const toScopedUrl = (rel) => new URL(rel, SCOPE_URL).href;

const ROOT_URL = toScopedUrl('./');
const OFFLINE_URL = toScopedUrl('offline.html');

const CORE_ASSETS = [
  './',
  'offline.html',
  'manifest.json',
  'landing.css',
  'ui/style.css',
  'ui/shell.css',
  'ui/ui.js',
  'ui/jalali.browser.js',
  'ui/MagnifyingDock.js',
  'ui/sport-catalog.js',
  'ui/fonts/vazirmatn.css',
  'ui/fonts/vazirmatn-arabic-wght-normal.woff2',
  'ui/icons/club-logo.png',
  'ui/icons/icon-192.png',
  'ui/icons/icon-512.png',
  'offline.js',
  'landing.js',
  'panel-init.js',
  'panel-overview.css',
  'panel-extras.js',
  'panel.js',
  'CardStack.js',
  'CardSwap.js',
  'StackedBars.js',
  'OneTimeCode.js',
  'ToastStack.js',
  'images/card-karate.jpg',
  'images/card-karate-kids.jpg',
  'images/card-crossfit-kids.jpg',
  'images/card-crossfit.jpg',
  'images/card-boxing.jpg',
  'images/card-muaythai.jpg',
  'images/card-gym.jpg'
].map(toScopedUrl);

const PUBLIC_API_PATHS = new Set(['api/config', 'api/payment', 'api/faq', 'api/honours-showcase']);
const AUTH_BYPASS_PATHS = new Set(['login', 'logout', 'impersonate']);

async function precacheAssets() {
  const cache = await caches.open(CACHE_NAME);
  const urls = CORE_ASSETS.concat(Array.from(PUBLIC_API_PATHS).map(toScopedUrl));
  await Promise.allSettled(
    urls.map(async (assetUrl) => {
      try {
        const res = await fetch(new Request(assetUrl, { cache: 'reload', credentials: 'omit' }));
        if (res && res.ok && res.status === 200 && !res.redirected) {
          await cache.put(assetUrl, res.clone());
        }
      } catch {
        /* Ignore individual precache failures so SW installation remains resilient */
      }
    })
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheAssets());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k.startsWith('arslan-dojo-'))
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (!data || data.type !== 'CLEAR_AUTH_CACHES') return;
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all([
        cache.delete(toScopedUrl('panel')),
        cache.delete(toScopedUrl('academy'))
      ])
    )
  );
});

function offlineJsonResponse(status = 503) {
  return new Response(
    JSON.stringify({
      ok: false,
      offline: true,
      error: 'اتصال اینترنت برقرار نیست؛ لطفاً پس از اتصال دوباره تلاش کنید.'
    }),
    {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      }
    }
  );
}

function isStaticAsset(relative) {
  if (relative === 'manifest.json' || relative === 'offline.html') return true;
  if (/^(ui\/|images\/)/.test(relative)) {
    return /\.(css|js|png|jpg|jpeg|svg|webp|woff2?|json)$/i.test(relative);
  }
  return /^(style|landing|offline|panel|panel-init|panel-extras|panel-overview|CardStack|CardSwap|StackedBars|OneTimeCode|ToastStack)\.(js|css)$/i.test(relative);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== SCOPE_URL.origin || !url.pathname.startsWith(SCOPE_URL.pathname)) return;

  const relative = url.pathname.slice(SCOPE_URL.pathname.length).replace(/\/+$/, '');
  if (AUTH_BYPASS_PATHS.has(relative) || /^(coach|admin)(\/|$)/.test(relative)) return;

  // 1. Page navigations: Network-first, cache non-redirect 200 HTML shell, fallback to cached page -> root -> offline.html
  if (request.mode === 'navigate') {
    const cleanUrl = url.origin + url.pathname;
    event.respondWith(
      fetch(request).then((response) => {
        if (response && response.ok && response.status === 200 && !response.redirected) {
          const ct = String(response.headers.get('content-type') || '');
          if (ct.includes('text/html')) {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(cleanUrl, copy)));
          }
        }
        return response;
      }).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return (
          (await cache.match(request)) ||
          (await cache.match(cleanUrl)) ||
          (await cache.match(OFFLINE_URL)) ||
          (await cache.match(ROOT_URL)) ||
          new Response('<html lang="fa" dir="rtl"><body style="font-family:sans-serif;text-align:center;padding:40px"><h1>اتصال اینترنت برقرار نیست</h1></body></html>', {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
          })
        );
      })
    );
    return;
  }

  // 2. Public read-only APIs (config, pricing/payment cards, FAQ): Network-first with cached offline fallback
  if (PUBLIC_API_PATHS.has(relative)) {
    const cleanUrl = url.origin + url.pathname;
    event.respondWith(
      fetch(request).then((response) => {
        if (response && response.ok && response.status === 200) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(cleanUrl, copy)));
        }
        return response;
      }).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match(cleanUrl)) || offlineJsonResponse(503);
      })
    );
    return;
  }

  // 3. Private / authenticated APIs: Never cache in CacheStorage; return structured offline JSON on network drop
  if (relative === 'api' || relative.startsWith('api/')) {
    event.respondWith(
      fetch(request).catch(() => offlineJsonResponse(503))
    );
    return;
  }

  // 4. Static assets: Network-first with exact & query-agnostic cache fallback for instant offline rendering
  if (!isStaticAsset(relative)) return;

  event.respondWith(
    fetch(request).then((response) => {
      if (response && response.ok && response.status === 200) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)));
      }
      return response;
    }).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return (
        (await cache.match(request)) ||
        (await cache.match(request, { ignoreSearch: true })) ||
        Response.error()
      );
    })
  );
});
