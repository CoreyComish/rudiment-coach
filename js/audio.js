/**
 * Audio engine: a look-ahead Web Audio metronome that can also play the
 * rudiment pattern, plus the iPhone workarounds that keep it audible.
 *
 * Timing model: beat b plays at context time tOf(b). A.aT/A.aB anchor the
 * current tempo, so tempo changes (nudges, sweeps) keep the beat grid intact.
 */

import { $ } from "./util.js";
import { barBeats } from "./rudiments.js";

export const A = {
  ctx: null,
  /** True while the mic is open: iOS then needs the play-and-record audio session. */
  recording: false,
  /** Called for every pattern note the scheduler reaches: onNote(time, event, beatsIntoStep). */
  onNote: null,
  /** Called with the time of every click the scheduler plays. */
  onClick: null,
  /** Called when the metronome starts. */
  onStart: null,
  /** True while the pattern only plays as an example, so nobody is expected to play along. */
  demo: false,
  on: false,
  bpm: 60,
  aT: 0,
  aB: 0,
  sched: 0,
  next: 0,
  pat: null,
  cyc: 0,
  idx: 0,
  sub: 1,
  click: true,
  play: false,
  gap: false,
  iv: null,
};
// iOS: web audio is muted by the silent switch and must be unlocked inside a tap.
// A looping silent <audio> element moves iOS into "playback" mode so the click is heard with the switch on.
let unmuteEl = null;
function silentWav() {
  const n = 4000,
    b = new ArrayBuffer(44 + n),
    v = new DataView(b),
    w = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, 36 + n, true);
  w(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  w(36, "data");
  v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
}
function unmute() {
  try {
    if (!unmuteEl) {
      unmuteEl = document.createElement("audio");
      unmuteEl.setAttribute("playsinline", "");
      unmuteEl.setAttribute("x-webkit-airplay", "deny");
      unmuteEl.loop = true;
      unmuteEl.preload = "auto";
      unmuteEl.src = silentWav();
      unmuteEl.style.display = "none";
      document.body.appendChild(unmuteEl);
    }
    const p = unmuteEl.play();
    if (p && p.catch) p.catch(() => {});
  } catch {
    // not supported here: carry on
  }
}
export function ctxOn() {
  try {
    if (navigator.audioSession)
      navigator.audioSession.type = A.recording ? "play-and-record" : "playback";
  } catch {
    // not supported here: carry on
  }
  unmute();
  if (!A.ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    A.ctx = new C();
    const n = A.ctx.createBuffer(1, A.ctx.sampleRate, A.ctx.sampleRate),
      d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    A.noise = n;
    A.out = A.ctx.createGain();
    A.out.gain.value = 0.9;
    A.out.connect(A.ctx.destination);
  }
  if (A.ctx.state !== "running") {
    try {
      A.ctx.resume();
    } catch {
      // not supported here: carry on
    }
  }
  try {
    const s = A.ctx.createBufferSource();
    s.buffer = A.ctx.createBuffer(1, 1, 22050);
    s.connect(A.ctx.destination);
    s.start(0);
  } catch {
    // not supported here: carry on
  }
}
export const tOf = (b) => A.aT + ((b - A.aB) * 60) / A.bpm;
export const bAt = (t) => A.aB + ((t - A.aT) * A.bpm) / 60;
// ci = count-in beats before the exercise starts; segs/off = the step's cue segments and where in them to resume
export function mStart(bpm, pat, ci, segs, off) {
  mStop();
  ctxOn();
  setTimeout(soundCheck, 1200);
  A.bpm = bpm || 60;
  A.aT = A.ctx.currentTime + 0.1;
  A.aB = 0;
  A.sched = 0;
  A.next = 0;
  A.ci = ci || 0;
  A.cyc = A.ci;
  A.idx = 0;
  A.segs = segs || null;
  A.off = off || 0;
  A.base = pat;
  A.pat = (A.segs && segAt(A.segs, A.off).seg.pat) || pat;
  A.on = true;
  if (A.onStart) A.onStart();
  A.iv = setInterval(tick, 25);
  tick();
}
function soundCheck() {
  const t = $("toast");
  if (A.on && A.ctx && A.ctx.state !== "running") {
    t.textContent =
      "No sound? The audio is still blocked. Tap Pause and then Play (or tap Hear it again), and check your volume.";
    t.hidden = false;
    clearTimeout(t._h);
    t._h = setTimeout(() => (t.hidden = true), 7000);
  }
}
export function mStop() {
  A.on = false;
  clearInterval(A.iv);
  try {
    unmuteEl && unmuteEl.pause();
  } catch {
    // not supported here: carry on
  }
}
export function mBpm(b) {
  if (!A.on) {
    A.bpm = b;
    return;
  }
  if (b === A.bpm) return;
  A.aT = tOf(A.sched);
  A.aB = A.sched;
  A.bpm = b;
}
// Segments: timed cues inside a step (hands separately, dynamics, rudiment switches). pb = beats played in this step.
export function segAt(sg, pb) {
  const L = sg.list,
    tot = L.reduce((a, s) => a + s.n, 0);
  let x = Math.max(0, pb);
  if (sg.repeat && tot) x %= tot;
  for (let i = 0; i < L.length; i++) {
    const s = L[i];
    if (!s.n || x < s.n || i === L.length - 1)
      return { i, seg: s, into: x, left: s.n ? Math.max(0, s.n - x) : Infinity };
    x -= s.n;
  }
}
export const segLv = (a) => {
  const s = a.seg;
  return s.lv != null ? s.lv : s.from + (s.to - s.from) * Math.min(1, a.into / s.n);
};
/** Where beat `rel` of the step falls: the pattern being played and the beats since it began. */
export function placeAt(rel) {
  const beat = rel + 1e-6; // tuplets and tempo changes leave float error
  if (!A.segs) return { pat: A.base, into: beat };
  const { seg, into } = segAt(A.segs, A.off + beat);
  return { pat: seg.pat || A.base, into, hand: seg.hand };
}
/** True on the first beat of a bar (bars follow the pattern: 4 beats, or 3). */
export function isDownbeat(rel) {
  const { pat, into } = placeAt(rel);
  return Math.floor(into) % barBeats(pat) === 0;
}
/** Gap click: one bar with the click, one bar silent. */
export const gapOff = (rel) =>
  A.gap && rel >= 0 && Math.floor(rel / barBeats(A.base) + 1e-9) % 2 === 1;
export const dynAt = (rel) =>
  A.segs && A.segs.dyn ? 0.15 + 0.85 * segLv(segAt(A.segs, A.off + rel)) : 1;
function click(t, level) {
  blip(t, level);
  if (A.onClick) A.onClick(t);
}
function tick() {
  if (!A.on) return;
  const h = bAt(A.ctx.currentTime + 0.12);
  while (A.next < h) {
    const b = A.next,
      rel = b - A.ci,
      whole = Math.abs(b - Math.round(b)) < 1e-6;
    if (rel < 0) {
      if (whole) click(tOf(b), Math.round(b) === 0 ? 2 : 1);
    } else if (A.click && !gapOff(rel)) click(tOf(b), whole ? (isDownbeat(rel) ? 2 : 1) : 0);
    A.next = Math.round((A.next + (rel < 0 ? 1 : 1 / A.sub)) * 1e6) / 1e6;
  }
  if (A.pat && A.pat.ev.length) {
    let guard = 0;
    while (A.cyc + A.pat.ev[A.idx].b < h && guard++ < 200) {
      const e = A.pat.ev[A.idx],
        b = A.cyc + e.b,
        rel = b - A.ci;
      if (A.play && !gapOff(rel)) hit(tOf(b), e, 60 / A.bpm, dynAt(rel));
      if (A.onNote && rel >= 0) A.onNote(tOf(b), e, rel);
      if (++A.idx >= A.pat.ev.length) {
        A.idx = 0;
        A.cyc += A.pat.beats;
        if (A.segs) {
          const sp = segAt(A.segs, A.off + A.cyc - A.ci).seg.pat;
          if (sp && sp !== A.pat) A.pat = sp;
        }
      }
    }
  }
  A.sched = h;
}
// Click levels: 0 = subdivision, 1 = beat, 2 = downbeat.
// While the mic listens, the click is a soft-edged sine: it has almost no energy above
// 3 kHz, where the hit detector listens, so it is far less likely to count as a hit.
export function blip(t, l) {
  const c = A.ctx,
    o = c.createOscillator(),
    g = c.createGain();
  if (A.recording) {
    o.frequency.value = [520, 660, 880][l];
    o.type = "sine";
    const v = [0.12, 0.3, 0.45][l];
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    o.connect(g).connect(A.out);
    o.start(t);
    o.stop(t + 0.08);
    return;
  }
  o.frequency.value = [1000, 1400, 1900][l];
  o.type = "square";
  const v = [0.06, 0.16, 0.24][l];
  g.gain.setValueAtTime(v, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
  o.connect(g).connect(A.out);
  o.start(t);
  o.stop(t + 0.05);
}
export function tap(t, v, len) {
  const c = A.ctx;
  t = Math.max(t, c.currentTime);
  const s = c.createBufferSource();
  s.buffer = A.noise;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 2200;
  f.Q.value = 1.2;
  const g = c.createGain();
  g.gain.setValueAtTime(v, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + (len || 0.05));
  s.connect(f).connect(g).connect(A.out);
  s.start(t, Math.random() * 0.5);
  s.stop(t + (len || 0.05) + 0.02);
}
export function hit(t, e, spb, v) {
  v = v == null ? 1 : v;
  if (e.z) {
    const len = e.len * spb * 0.92;
    for (let k = 0; k < len / 0.022; k++)
      tap(t + k * 0.022, (e.acc ? 0.5 : 0.32) * (k ? 0.6 : 1) * v, 0.03);
    return;
  }
  if (e.g === 1) tap(t - 0.03, 0.1 * v);
  if (e.g === 2) {
    tap(t - 0.07, 0.09 * v);
    tap(t - 0.04, 0.09 * v);
  }
  tap(t, (e.acc ? 0.95 : 0.38) * v, e.acc ? 0.08 : 0.05);
}

/** Two-note chime between steps. */
export function chime() {
  if (!A.ctx) return;
  const t = A.ctx.currentTime + 0.02;
  [880, 1320].forEach((f, i) => {
    const o = A.ctx.createOscillator(),
      g = A.ctx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.12, t + i * 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.25);
    o.connect(g).connect(A.out);
    o.start(t + i * 0.12);
    o.stop(t + i * 0.12 + 0.3);
  });
}
