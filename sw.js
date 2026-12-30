/**
 * Offline support. All files of one version are stored on the phone and served from there, so
 * the app opens instantly and never mixes files of two versions. A new version installs in the
 * background and waits until js/update.js says it's a good moment to switch.
 *
 * VERSION and FILES are generated: run `npm run sw` after changing any file of the app.
 */
// <generated>
const VERSION = "2b90666d5576";
const FILES = [
  "index.html",
  "manifest.webmanifest",
  "mic-worklet.js",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "css/app.css",
  "fonts/fonts.css",
  "fonts/AtkinsonHyperlegible-400.woff2",
  "fonts/AtkinsonHyperlegible-700.woff2",
  "fonts/Barlow-400.woff2",
  "fonts/Barlow-500.woff2",
  "fonts/Barlow-600.woff2",
  "fonts/BarlowCondensed-500.woff2",
  "fonts/BarlowCondensed-600.woff2",
  "fonts/BarlowCondensed-700.woff2",
  "fonts/BigShouldersDisplay.woff2",
  "js/app.js",
  "js/audio.js",
  "js/backup.js",
  "js/export.js",
  "js/mic.js",
  "js/plan.js",
  "js/progress.js",
  "js/rudiments.js",
  "js/timing.js",
  "js/update.js",
  "js/util.js",
  "vendor/abcjs-basic-min.js",
];
// </generated>
const PREFIX = "rudiment-coach-";
const CACHE = PREFIX + VERSION;

self.addEventListener("install", (event) => {
  // "reload" skips the browser's own cache, which could hold files of the previous version.
  const requests = FILES.map((file) => new Request(file, { cache: "reload" }));
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(requests))
      .then(() => caches.keys())
      .then((keys) => {
        // Versions 1-6 don't know how to ask for the switch, so don't wait for them.
        if (keys.some((key) => /-v\d+$/.test(key))) return self.skipWaiting();
      }),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "activate") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE))
      .then((old) => Promise.all(old.map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) =>
        request.mode === "navigate"
          ? cache.match("index.html")
          : cache.match(request, { ignoreSearch: true }),
      )
      .then((hit) => hit || fetch(request)),
  );
});
