const CACHE_NAME = "ausgaben-pwa-v1";
const ASSETS = ["./", "./index.html", "./app.js", "./manifest.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return; // Sheets & OAuth nie cachen
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});