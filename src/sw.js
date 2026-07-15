/* Price Monitoring — service worker
   Strategies:
   - Precache the app shell (home, section indexes, CSS, JS, logo).
   - HTML navigations: network-first, fall back to cache, fall back to offline shell.
   - Same-origin static assets (css/js/img/font): cache-first with background refresh.
*/
const CACHE_VERSION = "pm-v2";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const SHELL_ASSETS = [
  "/",
  "/scraping-data-ingestion-workflows/",
  "/data-normalization-promo-parsing-pipelines/",
  "/core-architecture-catalog-matching-fundamentals/",
  "/assets/css/tokens.css",
  "/assets/css/base.css",
  "/assets/css/components.css",
  "/assets/css/syntax.css",
  "/assets/js/main.js",
  "/favicon.svg",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      cache.addAll(SHELL_ASSETS).catch(() => {
        // Ignore individual asset failures so SW still installs.
        return Promise.all(
          SHELL_ASSETS.map((url) => cache.add(url).catch(() => null))
        );
      })
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => !k.startsWith(CACHE_VERSION))
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

function isHTMLRequest(req) {
  return (
    req.mode === "navigate" ||
    (req.method === "GET" && req.headers.get("accept")?.includes("text/html"))
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    // Pass through cross-origin (e.g. KaTeX CDN) with stale-while-revalidate.
    event.respondWith(staleWhileRevalidate(req));
    return;
  }

  if (isHTMLRequest(req)) {
    event.respondWith(networkFirst(req));
    return;
  }

  event.respondWith(cacheFirst(req));
});

async function networkFirst(req) {
  try {
    const fresh = await fetch(req);
    const cache = await caches.open(RUNTIME_CACHE);
    cache.put(req, fresh.clone());
    return fresh;
  } catch (e) {
    const cached = await caches.match(req);
    if (cached) return cached;
    const shell = await caches.match("/");
    if (shell) return shell;
    return new Response("Offline", { status: 503, statusText: "Offline" });
  }
}

async function cacheFirst(req) {
  const cached = await caches.match(req);
  if (cached) {
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          caches.open(RUNTIME_CACHE).then((c) => c.put(req, res));
        }
      })
      .catch(() => {});
    return cached;
  }
  try {
    const res = await fetch(req);
    if (res && res.status === 200) {
      const cache = await caches.open(RUNTIME_CACHE);
      cache.put(req, res.clone());
    }
    return res;
  } catch (e) {
    return new Response("", { status: 504 });
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(req);
  const network = fetch(req)
    .then((res) => {
      if (res && res.status === 200) cache.put(req, res.clone());
      return res;
    })
    .catch(() => cached);
  return cached || network;
}
