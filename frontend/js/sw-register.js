/**
 * Register the app-shell service worker on supported browsers.
 * Safe on localhost HTTP and when the site is served from `/` or `/frontend/`.
 */
(function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // file://, blocked workers, or an unsupported context — the app still runs.
    });
  });
})();
