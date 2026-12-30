/**
 * Offline support and updates. The service worker (sw.js) serves the app from the phone, so it
 * opens instantly. A new version downloads in the background and is switched to as a whole,
 * only at a moment when nothing on screen can be lost.
 */

/** Just after opening, a reload goes unnoticed. */
const OPENING_MS = 5000;

/** @param {() => boolean} isBusy true while a reload would interrupt the player or lose input */
export function initUpdates(isBusy) {
  if (!("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker;
  let registration = null;

  const apply = () => {
    if (registration && registration.waiting && sw.controller && !isBusy())
      registration.waiting.postMessage("activate");
  };

  // The first ever install also takes control, but there is nothing to update then.
  let hadController = !!sw.controller;
  sw.addEventListener("controllerchange", () => {
    if (hadController && !isBusy()) location.reload();
    hadController = true;
  });

  sw.register("sw.js", { updateViaCache: "none" })
    .then((reg) => {
      registration = reg;
      apply();
      reg.addEventListener("updatefound", () => {
        const worker = reg.installing;
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed" && performance.now() < OPENING_MS) apply();
        });
      });
    })
    .catch(() => {
      // offline use just won't be available
    });

  // A Home Screen app can stay open for days: look for updates when it comes back, and
  // switch over while it is out of sight.
  document.addEventListener("visibilitychange", () => {
    if (!registration) return;
    apply();
    if (!document.hidden) registration.update().catch(() => {});
  });
}
