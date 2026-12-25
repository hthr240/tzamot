/**
 * App-shell service worker for the Tzamot PWA.
 *
 * Caches same-origin static files only. API traffic always goes to the
 * network so slots, bookings, and admin data stay live.
 *
 * Bump CACHE_VERSION whenever any precached file changes or a new shell
 * file is added. See docs/architecture/frontend.md.
 */

const CACHE_VERSION = "tzamot-shell-v4";

/** Same-origin app-shell files, relative to this worker's scope (`./`). */
const SHELL_FILES = [
  "./index.html",
  "./admin.html",
  "./cancel.html",
  "./manifest.json",
  "./favicon.ico",
  "./css/base.css",
  "./css/booking.css",
  "./css/cancel.css",
  "./css/admin.css",
  "./js/config.js",
  "./js/api.js",
  "./js/booking.js",
  "./js/cancel.js",
  "./js/admin.js",
  "./js/admin-services.js",
  "./js/admin-availability.js",
  "./js/admin-schedule.js",
  "./js/sw-register.js",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-512-maskable.png",
];

const HTML_FILES = new Set(["./index.html", "./admin.html", "./cancel.html"]);

/**
 * @param {string} relativePath
 * @returns {string}
 */
function shellHref(relativePath) {
  return new URL(relativePath, self.registration.scope).href;
}

/**
 * Map a request URL to a precached shell path, or null if it is not shell.
 * Query strings are ignored so `index.html?utm=…` still hits the cache.
 *
 * @param {URL} url
 * @returns {string | null}
 */
function shellPathForUrl(url) {
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin) {
    return null;
  }

  const scopePath = scope.pathname;
  let pathname = url.pathname;
  if (pathname === scopePath.slice(0, -1) || pathname === scopePath) {
    return "./index.html";
  }
  if (!pathname.startsWith(scopePath)) {
    return null;
  }

  const relative = `./${pathname.slice(scopePath.length)}`;
  return SHELL_FILES.includes(relative) ? relative : null;
}

/**
 * True when this request must never be answered from CacheStorage.
 *
 * @param {Request} request
 * @param {URL} url
 * @returns {boolean}
 */
function mustBypassCache(request, url) {
  if (request.method !== "GET") {
    return true;
  }
  if (url.origin !== self.location.origin) {
    return true;
  }
  if (request.headers.has("Authorization")) {
    return true;
  }
  // Same-origin API prefix if a reverse proxy ever mounts the backend here.
  // `/admin.html` is shell; `/admin/ping` is not in SHELL_FILES and is skipped
  // by the allow-list below. Do not treat every `/admin…` path as API.
  const scopePath = new URL(self.registration.scope).pathname;
  const relativePath = url.pathname.startsWith(scopePath)
    ? `/${url.pathname.slice(scopePath.length)}`
    : url.pathname;
  if (relativePath === "/api" || relativePath.startsWith("/api/")) {
    return true;
  }
  // Lookup and client cancel must stay live even if a reverse proxy ever
  // mounts the API on this origin. DELETE already bypasses as a non-GET.
  if (
    relativePath === "/appointments" ||
    relativePath.startsWith("/appointments/")
  ) {
    return true;
  }
  return false;
}

/**
 * Only cache successful same-origin ("basic") responses.
 *
 * @param {Response} response
 * @returns {boolean}
 */
function isCacheable(response) {
  return Boolean(response && response.ok && response.type === "basic");
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (mustBypassCache(request, url)) {
    return;
  }

  const shellPath = shellPathForUrl(url);
  if (!shellPath) {
    return;
  }

  if (HTML_FILES.has(shellPath) || request.mode === "navigate") {
    event.respondWith(networkFirstHtml(request, shellPath));
    return;
  }

  event.respondWith(cacheFirstStatic(request, shellPath));
});

/**
 * Fresh HTML when online; cached shell when the network is down.
 *
 * @param {Request} request
 * @param {string} shellPath
 * @returns {Promise<Response>}
 */
async function networkFirstHtml(request, shellPath) {
  const cache = await caches.open(CACHE_VERSION);
  const cachedHref = shellHref(shellPath);

  try {
    const fresh = await fetch(request);
    if (isCacheable(fresh)) {
      await cache.put(cachedHref, fresh.clone());
    }
    return fresh;
  } catch (error) {
    const cached =
      (await cache.match(cachedHref)) || (await cache.match(request));
    if (cached) {
      return cached;
    }
    throw error;
  }
}

/**
 * Precached CSS / JS / icons / manifest. Network only on a cache miss.
 *
 * @param {Request} request
 * @param {string} shellPath
 * @returns {Promise<Response>}
 */
async function cacheFirstStatic(request, shellPath) {
  const cache = await caches.open(CACHE_VERSION);
  const cachedHref = shellHref(shellPath);
  const cached =
    (await cache.match(cachedHref)) || (await cache.match(request));
  if (cached) {
    return cached;
  }

  const fresh = await fetch(request);
  if (isCacheable(fresh)) {
    await cache.put(cachedHref, fresh.clone());
  }
  return fresh;
}
