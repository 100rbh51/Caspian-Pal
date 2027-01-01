// Service worker for the installed web app. It is not used in the Android app or during development.
// It keeps the app's own code available offline and never stores photos, videos or Supabase data.
// The build (vite.config.js) fills in CACHE_VERSION and PRECACHE and writes the result to sw.js.
const CACHE_VERSION = '__CACHE_VERSION__';
const PRECACHE = /* __PRECACHE__ */ [];
const CACHE_PREFIX = 'caspian-app-';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;
// Hashed build files: safe to keep until the next version replaces them.
const CODE_FILE = /\/assets\/[^/]+\.(?:js|css|woff2?)$/;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names
    .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
    .map((name) => caches.delete(name)))));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Supabase, fonts and every photo or video go straight to the network.
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    // Always try for the latest app first; the cached shell is only the offline fallback.
    const home = url.pathname === '/' || url.pathname === '/home';
    event.respondWith(fetch(request).catch(async () => (await caches.match(home ? './' : 'app.html')) || Response.error()));
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && response.type === 'basic' && CODE_FILE.test(url.pathname)) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)));
    }
    return response;
  })());
});
