/** Small DOM, text and date helpers shared by the app modules. */

export const $ = (id) => document.getElementById(id);

export const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

const pad = (n) => String(n).padStart(2, "0");

/** Local calendar date as YYYY-MM-DD. */
export const dstr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => dstr(new Date());

/** Parses YYYY-MM-DD as a local date (not UTC). */
export const pdate = (s) => {
  const [a, b, c] = s.split("-").map(Number);
  return new Date(a, b - 1, c);
};
export const daysBetween = (a, b) => Math.round((pdate(b) - pdate(a)) / 864e5);
export const fmtDate = (s) =>
  pdate(s).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

/** Seconds as m:ss, rounded up so a running timer never shows 0:00 early. */
export const mmss = (s) => {
  s = Math.max(0, Math.ceil(s));
  return Math.floor(s / 60) + ":" + pad(s % 60);
};

/** Keeps a tempo in the metronome's range. */
export const clampB = (b) => Math.max(30, Math.min(260, Math.round(b)));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
