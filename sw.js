const CACHE = "hello-v3";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./border-glow.css",
  "./data.js",
  "./logic.js",
  "./border-glow.js",
  "./app.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./fonts/fraunces-latin.woff2",
  "./fonts/fraunces-latin-ext.woff2",
  "./fonts/outfit-latin.woff2",
  "./fonts/outfit-latin-ext.woff2"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
