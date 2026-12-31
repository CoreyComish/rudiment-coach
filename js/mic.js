/**
 * Mic timing: listens to the practice pad through the microphone, finds each
 * hit (see mic-worklet.js) and compares it with the note the metronome expected.
 *
 * The mic shares the metronome's AudioContext, so hits and clicks are on one clock.
 * The only unknown is the total delay from a scheduled click to the mic hearing a
 * hit played with it (speaker or headphone output delay + mic input delay).
 * Calibration measures it, either by letting the mic hear the phone's own clicks
 * (speaker) or by having the player play along with the click (headphones).
 *
 * Mic settings live in their own storage key; practice progress is never touched here.
 */

import { A, ctxOn, tap, blip, placeAt } from "./audio.js";
import { $, esc, today, fmtDate, sleep } from "./util.js";
import {
  sdev,
  median,
  matchNote,
  matchWindow,
  noteSpacing,
  isTricky,
  robustSpread,
  newTally,
  addToTally,
  msWord,
} from "./timing.js";

const SETTINGS_KEY = "rudiment-coach-mic";
const SAVED_FIELDS = ["enabled", "want", "lat", "sens", "dev", "calAt", "calMode", "bleed"];

export const MIC = {
  // saved settings
  enabled: null, // master switch: off hides every mic feature (null = not chosen yet)
  want: false, // mic timing switched on in the session runner
  lat: null, // calibrated total delay in ms, or null
  sens: 6, // hit sensitivity 1-10
  dev: "", // chosen input device id ("" = default)
  calAt: null,
  calMode: "",
  bleed: 0, // peak level at which the speaker click leaks into the mic (0 = none heard)
  // live state
  live: false,
  opening: null,
  graph: null,
  workletCtx: null,
  hits: [], // detected hits {t (context seconds), p (peak), used?}
  expected: [], // notes waiting to be matched {t, h, g, w}
  clicks: [], // recent click times, to recognise click leaking into the mic
  level: 0,
  listeners: [],
  step: null, // tally for the current step
  recent: [], // last few matched offsets, for the live strip
  error: "",
  calibrating: false,
};

let getSession = () => null;
let getPhase = () => null;

try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
  for (const k of SAVED_FIELDS) if (saved[k] != null) MIC[k] = saved[k];
} catch {
  // unreadable settings: keep the defaults
}
// Before the switch existed: on if the mic had been used, otherwise off.
if (typeof MIC.enabled !== "boolean") MIC.enabled = MIC.lat != null || !!MIC.want;

/** Mic timing is active in sessions only when the feature is switched on and turned on there. */
export const micActive = () => MIC.enabled && MIC.want;

function saveSettings() {
  const out = {};
  for (const k of SAVED_FIELDS) out[k] = MIC[k];
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(out));
  } catch {
    // storage full or blocked: settings just won't persist
  }
}

/** Total delay from a scheduled click to the mic hearing a matching hit, in seconds. */
export function micDelay() {
  if (MIC.lat != null) return MIC.lat / 1000;
  // Uncalibrated: a rough guess from what the browser reports.
  const c = A.ctx;
  return ((c && c.outputLatency) || 0) + ((c && c.baseLatency) || 0) + 0.02;
}

function errorText(e) {
  switch (e && e.name) {
    case "NotAllowedError":
      return "The microphone is blocked. Allow it when asked. If you said no earlier, turn it back on in the iPhone Settings app (Apps › Safari › Microphone) and try again.";
    case "NotFoundError":
      return "No microphone was found.";
    case "NoGetUserMedia":
      return "This browser can't use the microphone here. Open the app from your Home Screen or in Safari.";
    default:
      return `The microphone could not start (${(e && e.message) || "unknown error"}).`;
  }
}

async function getStream() {
  const base = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  if (!MIC.dev) return navigator.mediaDevices.getUserMedia({ audio: base });
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { ...base, deviceId: { exact: MIC.dev } },
    });
  } catch (e) {
    if (e.name !== "OverconstrainedError" && e.name !== "NotFoundError") throw e;
    MIC.dev = ""; // the chosen mic is gone: fall back to the default one
    saveSettings();
    return navigator.mediaDevices.getUserMedia({ audio: base });
  }
}

/** Opens the mic. Call from a tap: it may create the AudioContext and ask for permission. */
export async function micOpen() {
  if (MIC.live) return;
  if (MIC.opening) return MIC.opening;
  MIC.opening = (async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw Object.assign(new Error("no getUserMedia"), { name: "NoGetUserMedia" });
    }
    A.recording = true;
    ctxOn();
    let stream;
    try {
      stream = await getStream();
    } catch (e) {
      A.recording = false;
      ctxOn();
      throw e;
    }
    const c = A.ctx;
    if (MIC.workletCtx !== c) {
      try {
        await c.audioWorklet.addModule("mic-worklet.js");
      } catch (e) {
        for (const t of stream.getTracks()) t.stop();
        A.recording = false;
        ctxOn();
        throw e;
      }
      MIC.workletCtx = c;
    }
    try {
      await c.resume();
    } catch {
      // resumed on the next tap instead
    }
    // mic -> 3 kHz high-pass (pad attack stays, the soft sine click mostly goes) -> detector
    const src = c.createMediaStreamSource(stream);
    const hp1 = c.createBiquadFilter();
    const hp2 = c.createBiquadFilter();
    for (const f of [hp1, hp2]) {
      f.type = "highpass";
      f.frequency.value = 3000;
      f.Q.value = 0.707;
    }
    const node = new AudioWorkletNode(c, "onset", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    node.port.onmessage = onWorkletMessage;
    node.port.postMessage({ sens: MIC.sens });
    // A silent path to the speakers keeps the detector running in every browser.
    const mute = c.createGain();
    mute.gain.value = 0;
    src.connect(hp1).connect(hp2).connect(node).connect(mute).connect(c.destination);
    for (const t of stream.getAudioTracks()) t.onended = () => micClose();
    Object.assign(MIC, {
      graph: { stream, src, node, mute, timer: setInterval(settle, 60) },
      live: true,
      hits: [],
      expected: [],
      error: "",
    });
    listDevices();
  })();
  try {
    await MIC.opening;
  } finally {
    MIC.opening = null;
  }
}

export function micClose() {
  if (!MIC.live) return;
  const g = MIC.graph;
  clearInterval(g.timer);
  MIC.live = false;
  MIC.graph = null;
  MIC.hits = [];
  MIC.expected = [];
  MIC.clicks = [];
  try {
    for (const t of g.stream.getTracks()) t.stop();
    g.src.disconnect();
    g.node.disconnect();
    g.mute.disconnect();
  } catch {
    // already torn down
  }
  A.recording = false;
  try {
    if (navigator.audioSession) navigator.audioSession.type = "playback";
  } catch {
    // older iOS: no audioSession API
  }
}

function onWorkletMessage(e) {
  const d = e.data;
  if (d.l != null) MIC.level = d.l;
  if (d.o != null && A.ctx) {
    const t = d.o / A.ctx.sampleRate;
    MIC.hits.push({ t, p: d.p });
    for (const f of MIC.listeners) f(t, d.p);
  }
}

async function listDevices() {
  try {
    const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(
      (d) => d.kind === "audioinput",
    );
    if (inputs.length < 2) {
      $("msDevRow").hidden = true;
      return;
    }
    $("msDev").innerHTML =
      '<option value="">Default microphone</option>' +
      inputs
        .map((d) => `<option value="${esc(d.deviceId)}">${esc(d.label || "Microphone")}</option>`)
        .join("");
    $("msDev").value = MIC.dev;
    $("msDevRow").hidden = false;
  } catch {
    $("msDevRow").hidden = true;
  }
}

// ---------- Matching hits to the pattern's notes ----------

/** Hooked into the metronome: every pattern note it schedules becomes an expected note. */
function expectNote(t, e, rel) {
  if (!MIC.live || !MIC.step || A.demo) return;
  const { hand } = placeAt(rel);
  if (hand && hand !== e.h) return; // one-hand bars: the other hand's notes aren't played
  const spacing = (noteSpacing(A.pat, e) * 60) / A.bpm;
  MIC.expected.push({
    t,
    h: e.h,
    g: e.g,
    z: e.z,
    w: matchWindow(spacing),
    tricky: isTricky(e, spacing),
  });
}

export function micStepStart() {
  MIC.step = newTally();
  MIC.recent = [];
  MIC.expected = [];
  micDraw();
}

/** Notes scheduled before a pause never get played, so forget them. */
export function micPause() {
  MIC.expected = [];
}

function record(note, ms) {
  if (ms != null) ms = Math.round(ms * 10) / 10; // keeps the saved tally small
  addToTally(MIC.step, note.h, ms, note.tricky);
  const s = getSession();
  if (s && s.plan[s.bi].kind === "rud") {
    s.micB = s.micB || {};
    s.micB[s.bi] = s.micB[s.bi] || newTally();
    addToTally(s.micB[s.bi], note.h, ms, note.tricky);
  }
  if (ms != null) {
    MIC.recent.push({ ms, h: note.h });
    if (MIC.recent.length > 16) MIC.recent.shift();
  }
}

function noteClick(t) {
  if (!MIC.live || !MIC.bleed) return;
  MIC.clicks.push(t);
  if (MIC.clicks.length > 64) MIC.clicks.shift();
}

/** Hits that are only the click leaking from the speaker into the mic: quiet, and right on a click. */
function dropClickLeaks(delay) {
  if (!MIC.bleed) return;
  for (const h of MIC.hits) {
    if (h.used || h.p > MIC.bleed * 4) continue;
    if (MIC.clicks.some((c) => Math.abs(h.t - delay - c) < 0.012)) h.used = true;
  }
}

/** Settles each expected note once its window has passed (plus time for the worklet's message). */
function settle() {
  if (!MIC.live || !A.ctx) return;
  const now = A.ctx.currentTime;
  const delay = micDelay();
  let changed = false;
  dropClickLeaks(delay);
  while (MIC.expected.length) {
    const note = MIC.expected[0];
    if (now - delay <= note.t + note.w + 0.06) break;
    MIC.expected.shift();
    const m = matchNote(note, MIC.hits, delay);
    if (m) m.hit.used = true;
    if (MIC.step) {
      record(note, m ? m.offset * 1000 : null);
      changed = true;
    }
  }
  const cutoff = now - delay - 1.5;
  const old = MIC.hits.findIndex((h) => h.t - delay >= cutoff);
  if (old > 0) MIC.hits.splice(0, old);
  else if (old < 0) MIC.hits.length = 0;
  if (changed) micDraw();
}

// ---------- Live display in the session runner ----------

function setLive(verdict, cls, spread, hands) {
  $("mlVerdict").textContent = verdict;
  $("mlVerdict").className = cls;
  $("mlSpread").textContent = spread;
  $("mlHands").innerHTML = hands;
}

const uncalibratedNote = () =>
  MIC.lat == null
    ? "Not calibrated yet, so the numbers may be shifted. Calibrate under Options › Mic timing setup."
    : "";

function drawStrip() {
  $("mlStrip").toggleAttribute("hidden", false);
  const W = 320;
  const mid = W / 2;
  const scale = 150 / 80; // ±80 ms fills the strip (early on the left, late on the right)
  let g =
    `<rect x="${mid - 20 * scale}" y="6" width="${40 * scale}" height="30" rx="4" fill="#26262c"/>` +
    `<line x1="${mid}" x2="${mid}" y1="2" y2="40" stroke="#fff" stroke-width="2"/>`;
  MIC.recent.forEach((x, i) => {
    const X = mid + Math.max(-80, Math.min(80, x.ms)) * scale;
    const left = x.h === "L";
    const opacity = (0.25 + (0.75 * (i + 1)) / MIC.recent.length).toFixed(2);
    g += `<circle cx="${X.toFixed(1)}" cy="${left ? 27 : 15}" r="5" fill="${left ? "#ff4a63" : "#c4cad3"}" opacity="${opacity}"/>`;
  });
  $("mlStrip").innerHTML = g;
}

export function micDraw() {
  const box = $("micLive");
  const pressed = String(!!MIC.want);
  $("oMic").setAttribute("aria-pressed", pressed);
  $("oMic").textContent = "Mic timing: " + (MIC.want ? "on" : "off");
  $("oPat").disabled = micActive();
  $("oPatLab").classList.toggle("mute", micActive());
  const s = getSession();
  box.hidden = !(micActive() && s);
  if (box.hidden) return;
  $("mlStrip").innerHTML = "";
  $("mlStrip").toggleAttribute("hidden", true);
  if (MIC.error) return setLive("Mic off", "", "", esc(MIC.error));
  if (!MIC.live) return setLive("Mic starts when you tap Play", "", "", esc(uncalibratedNote()));
  const p = getPhase();
  if (!p || !p.bpm) return setLive("No click in this step", "", "", "");
  const st = MIC.step;
  if (MIC.recent.length < 4) {
    const deaf = st && st.n > 8 && !st.hit;
    return setLive(
      deaf ? "No hits heard" : "Listening…",
      "",
      "",
      esc(
        deaf
          ? "Move the phone closer to the pad, or raise the sensitivity under Options › Mic timing setup."
          : uncalibratedNote(),
      ),
    );
  }
  const last = MIC.recent.slice(-12).map((x) => x.ms);
  const avg = Math.round(median(last));
  const spread = Math.round(robustSpread(last));
  const hand = (k) => (st[k].length >= 3 ? Math.round(median(st[k].slice(-24))) : null);
  const r = hand("R");
  const l = hand("L");
  const parts = [];
  if (r != null) parts.push(`<span class="hR">Right ${esc(msWord(r))}</span>`);
  if (l != null) parts.push(`<span class="hL">Left ${esc(msWord(l))}</span>`);
  if (st.n) parts.push(`heard ${Math.round((st.hit / st.n) * 100)}%`);
  if (st.tricky > st.n / 2)
    parts.push("rough here: flams, drags and fast notes are hard to hear apart");
  setLive(
    Math.abs(avg) <= 10 ? "On time" : `${Math.abs(avg)} ms ${avg < 0 ? "early" : "late"}`,
    Math.abs(avg) <= 10 ? "ok" : "off",
    `spread ±${spread} ms`,
    parts.join(" · "),
  );
  drawStrip();
}

/** Opens the mic if mic timing is on. Call from a tap (Start, Play). */
export function micEnsure() {
  if (!micActive() || MIC.live) return;
  MIC.error = "";
  micOpen()
    .then(() => {
      // The session may have ended while the permission question was open.
      if (!getSession() || !micActive()) micClose();
      micDraw();
    })
    .catch((e) => {
      MIC.error = errorText(e);
      micDraw();
    });
}

// ---------- Setup card: mic check, sensitivity, input, calibration ----------

let check = null;

const setupMsg = (t) => ($("msMsg").textContent = t);

function showCalibration() {
  $("msCal").textContent =
    MIC.lat == null
      ? "Not calibrated yet."
      : `Calibrated ${MIC.calAt ? fmtDate(MIC.calAt) : ""}: ${Math.round(MIC.lat)} ms total delay ` +
        `(${MIC.calMode === "play" ? "play along" : "speaker"}). Calibrate again if you switch between speaker and headphones.`;
}

function flash() {
  const f = $("msFlash");
  f.classList.add("on");
  clearTimeout(f._t);
  f._t = setTimeout(() => f.classList.remove("on"), 90);
}

async function checkStart() {
  if (getSession() || !MIC.enabled) return;
  try {
    await micOpen();
  } catch (e) {
    setupMsg(errorText(e));
    return;
  }
  check = {
    n: 0,
    onHit: () => {
      check.n++;
      $("msCount").textContent = check.n;
      flash();
    },
  };
  MIC.listeners.push(check.onHit);
  $("msCount").textContent = "0";
  $("msLive").hidden = false;
  $("msGo").textContent = "Stop mic check";
  $("msGo").classList.remove("primary");
  setupMsg(
    "Listening. Play single strokes: each hit should flash and add one to the count. If soft taps don't count, raise the sensitivity, but not so far that the click or room noise counts.",
  );
  const meter = () => {
    if (!check) return;
    requestAnimationFrame(meter);
    const db = 20 * Math.log10(Math.max(MIC.level, 1e-5));
    $("msBar").style.width = Math.max(0, Math.min(100, ((db + 70) / 70) * 100)) + "%";
  };
  meter();
}

function checkStop() {
  if (!check) return;
  MIC.listeners = MIC.listeners.filter((f) => f !== check.onHit);
  check = null;
  $("msGo").textContent = "Start mic check";
  $("msGo").classList.add("primary");
  $("msBar").style.width = "0";
  if (!getSession() && !MIC.calibrating) micClose();
}

const firstHitIn = (hits, from, to) => hits.find((t) => t >= from && t < to);

/** Speaker: the mic hears the phone's own clicks, which measures the delay directly. */
async function calibrateSpeaker(c, heard) {
  setupMsg("Calibrating… stay quiet while the phone plays 12 clicks.");
  const t0 = c.currentTime + 0.8;
  const times = [];
  for (let i = 0; i < 12; i++) {
    times.push(t0 + i * 0.6);
    tap(t0 + i * 0.6, 1, 0.03);
  }
  await sleep((t0 - c.currentTime + 12 * 0.6 + 0.8) * 1000);
  const d = times
    .map((s) => {
      const h = firstHitIn(heard, s - 0.002, s + 0.45);
      return h == null ? null : h - s;
    })
    .filter((v) => v != null);
  if (d.length < 8) {
    setupMsg(
      `Only heard ${d.length} of 12 clicks. If headphones are in, use “Play along” instead. Otherwise turn the volume up or raise the sensitivity, then try again.`,
    );
    return;
  }
  const med = median(d);
  if (median(d.map((v) => Math.abs(v - med))) > 0.006) {
    setupMsg(
      "The clicks were heard at uneven times (a noisy room?). Try again somewhere quieter, or use “Play along”.",
    );
    return;
  }
  saveCalibration(med, "spk");
  // Bleed check: does the soft practice click itself trigger the hit detector?
  setupMsg("Checking that the practice click isn't mistaken for hits…");
  heard.length = 0;
  const peaks = [];
  const onPeak = (t, p) => peaks.push({ t, p });
  MIC.listeners.push(onPeak);
  const t1 = c.currentTime + 0.5;
  const clicks = [];
  for (let i = 0; i < 8; i++) {
    clicks.push(t1 + i * 0.5);
    blip(t1 + i * 0.5, i % 4 ? 1 : 2);
  }
  await sleep((t1 - c.currentTime + 8 * 0.5 + 0.6) * 1000);
  MIC.listeners = MIC.listeners.filter((f) => f !== onPeak);
  const leaks = peaks.filter((h) => clicks.some((s) => Math.abs(h.t - s - med) < 0.03));
  const bleed = clicks.filter((s) => leaks.some((h) => Math.abs(h.t - s - med) < 0.03)).length;
  MIC.bleed = leaks.reduce((m, h) => Math.max(m, h.p), 0);
  saveSettings();
  setupMsg(
    `Done: ${MIC.lat} ms total delay.` +
      (bleed >= 2
        ? ` The mic hears the practice click (${bleed} of 8), so the app will ignore quiet sounds that land exactly on a click. Headphones are still the most reliable.`
        : " The practice click doesn't set off the mic, so the speaker is fine."),
  );
}

/** Headphones: the player plays along with 16 clicks; their median offset is the delay. */
async function calibratePlayAlong(c, heard) {
  const spb = 0.75; // 80 BPM
  const t0 = c.currentTime + 0.6;
  const times = [];
  setupMsg(
    "Sticks ready. After 4 count-in clicks, play one single stroke exactly with each of the next 16 clicks.",
  );
  for (let i = 0; i < 4; i++) blip(t0 + i * spb, i ? 1 : 2);
  for (let i = 0; i < 16; i++) {
    const s = t0 + (4 + i) * spb;
    times.push(s);
    blip(s, i % 4 ? 1 : 2);
  }
  await sleep((t0 - c.currentTime + 20 * spb + 0.8) * 1000);
  // The first 4 strokes are for settling in.
  const d = times
    .slice(4)
    .map((s) => {
      const h = firstHitIn(heard, s - 0.12, s + 0.5);
      return h == null ? null : h - s;
    })
    .filter((v) => v != null);
  if (d.length < 8) {
    setupMsg(
      `Only heard ${d.length} of your last 12 strokes. Play a little louder or raise the sensitivity, then try again.`,
    );
    return;
  }
  const spread = Math.round(sdev(d) * 1000);
  MIC.bleed = 0; // headphones: no click reaches the mic
  saveCalibration(median(d), "play");
  setupMsg(
    `Done: ${MIC.lat} ms total delay. Your strokes were spread ±${spread} ms` +
      (spread > 25 ? ", which is quite wide, so running it again is worth it." : "."),
  );
}

function saveCalibration(seconds, mode) {
  MIC.lat = Math.round(seconds * 1000);
  MIC.calMode = mode;
  MIC.calAt = today();
  saveSettings();
  showCalibration();
}

async function calibrate(mode) {
  if (getSession() || MIC.calibrating || !MIC.enabled) return;
  const wasChecking = !!check;
  checkStop();
  try {
    await micOpen();
  } catch (e) {
    setupMsg(errorText(e));
    return;
  }
  MIC.calibrating = true;
  $("msCalSpk").disabled = $("msCalPlay").disabled = true;
  const heard = [];
  const onHit = (t) => heard.push(t);
  MIC.listeners.push(onHit);
  try {
    if (mode === "spk") await calibrateSpeaker(A.ctx, heard);
    else await calibratePlayAlong(A.ctx, heard);
  } finally {
    MIC.listeners = MIC.listeners.filter((f) => f !== onHit);
    MIC.calibrating = false;
    $("msCalSpk").disabled = $("msCalPlay").disabled = false;
    if (wasChecking) checkStart();
    else if (!getSession()) micClose();
  }
}

/**
 * Wires the mic into the app.
 * @param {{session: () => object|null, phase: () => object|null, onToggle: (on:boolean) => void}} deps
 */
export function initMic({ session, phase, onToggle }) {
  getSession = session;
  getPhase = phase;
  A.onNote = expectNote;
  A.onClick = noteClick;

  $("oMic").onclick = () => {
    MIC.want = !MIC.want;
    saveSettings();
    if (MIC.want) micEnsure();
    else micClose();
    onToggle(micActive());
    micDraw();
  };
  const applyEnabled = () => {
    document.body.classList.toggle("no-mic", !MIC.enabled);
    $("micEnabled").checked = MIC.enabled;
    $("micOffNote").hidden = MIC.enabled;
  };
  $("micEnabled").onchange = () => {
    MIC.enabled = $("micEnabled").checked;
    saveSettings();
    if (!MIC.enabled) {
      checkStop();
      micClose();
      setupMsg("");
    } else if (getSession()) micEnsure();
    applyEnabled();
    onToggle(micActive());
    micDraw();
  };
  applyEnabled();
  $("msGo").onclick = () => {
    if (check) {
      checkStop();
      setupMsg("");
    } else checkStart();
  };
  $("msSens").value = MIC.sens;
  $("msSensV").textContent = MIC.sens;
  $("msSens").oninput = () => {
    MIC.sens = +$("msSens").value;
    $("msSensV").textContent = MIC.sens;
    saveSettings();
    if (MIC.graph) MIC.graph.node.port.postMessage({ sens: MIC.sens });
  };
  $("msDev").onchange = () => {
    MIC.dev = $("msDev").value;
    saveSettings();
    const wasChecking = !!check;
    checkStop();
    micClose();
    if (wasChecking) checkStart();
  };
  $("msCalSpk").onclick = () => calibrate("spk");
  $("msCalPlay").onclick = () => calibrate("play");
  showCalibration();

  // iOS stops the mic in the background anyway; close it cleanly and reopen on the next Play.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    checkStop();
    micClose();
    micDraw();
  });
  window.addEventListener("hashchange", () => {
    if (location.hash !== "#options") checkStop();
  });
  micDraw();
}
