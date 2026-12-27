/**
 * Offline support. Every request goes to the network first, so updates show up
 * straight away; if the network is missing or slow, the cached copy is used.
 */
const CACHE = "rudiment-coach-v5";
const FILES = [
  "./",
  "index.html",
  "css/app.css",
  "fonts/fonts.css",
  "js/app.js",
  "js/audio.js",
  "js/backup.js",
  "js/mic.js",
  "js/rudiments.js",
  "js/timing.js",
  "js/util.js",
  "mic-worklet.js",
  "vendor/abcjs-basic-min.js",
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "apple-touch-icon.png",
  "fonts/AtkinsonHyperlegible-400.woff2",
  "fonts/AtkinsonHyperlegible-700.woff2",
  "fonts/Barlow-400.woff2",
  "fonts/Barlow-500.woff2",
  "fonts/Barlow-600.woff2",
  "fonts/BarlowCondensed-500.woff2",
  "fonts/BarlowCondensed-600.woff2",
  "fonts/BarlowCondensed-700.woff2",
  "fonts/BigShouldersDisplay.woff2",
];
const NETWORK_TIMEOUT_MS = 3000;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function fromNetwork(request) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), NETWORK_TIMEOUT_MS);
    fetch(request).then(
      (response) => {
        clearTimeout(timer);
        resolve(response);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fromNetwork(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches
          .match(request, { ignoreSearch: true })
          .then((hit) => hit || (request.mode === "navigate" ? caches.match("index.html") : hit))
          .then((hit) => hit || Response.error()),
      ),
  );
});
