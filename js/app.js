/**
 * Rudiment Coach: daily rudiment practice (10 to 60 minutes) for the practice pad.
 *
 * This module owns the saved progress (ST = state, SESS = sessions), runs the timed
 * session, and renders the views. The coaching rules (progress.js), the daily plan
 * (plan.js), audio, mic timing, exports and backups live in their own modules.
 */

import { RUD, FAM, TIP, TIP_ID, ORDER, byId, barBeats, cycleBeats, countOf } from "./rudiments.js";
import { makePlan, planKey } from "./plan.js";
import {
  RLAB,
  freshState,
  completeState,
  unlockedIds,
  liveSessions,
  practiceMinutes,
  focusId,
  recordSession,
  streak,
} from "./progress.js";
import { exportCsv, exportText } from "./export.js";
import { initUpdates } from "./update.js";
import { $, esc, dstr, today, pdate, fmtDate, mmss, clampB } from "./util.js";
import {
  A,
  ctxOn,
  mStart,
  mStop,
  mBpm,
  bAt,
  segAt,
  segLv,
  placeAt,
  isDownbeat,
  gapOff,
  chime,
} from "./audio.js";
import {
  MIC,
  micActive,
  initMic,
  micDraw,
  micEnsure,
  micPause,
  micStepStart,
  micClose,
} from "./mic.js";
import { summarize, summaryText, summaryShort, looksOff } from "./timing.js";
import {
  STORE_KEY,
  RUN_KEY,
  PREV_KEY,
  BACKUP_KEY,
  readStore,
  writeStore,
  backupJson,
  parseBackup,
  describe,
} from "./backup.js";

// ---------- State ----------
let ST = freshState(),
  SESS = [],
  loaded = false,
  unsaved = false, // the last session is only in memory because saving failed
  shownDate = today();

// ---------- Storage: on this device only ----------
const installed = () =>
  window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Remembers how many sessions exist in a backup file, for the reminder. */
function noteBackup(sessions) {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify({ at: new Date().toISOString(), sessions }));
  } catch {
    // only the reminder depends on it
  }
}
/** Sessions finished since the last backup file. */
function sessionsNotBackedUp() {
  let saved = 0;
  try {
    saved = JSON.parse(localStorage.getItem(BACKUP_KEY) || "{}").sessions || 0;
  } catch {
    // unreadable: treat as never backed up
  }
  return Math.max(0, SESS.length - saved);
}
const BACKUP_EVERY = 5;

function statusLine() {
  if (isIOS() && !installed())
    return "Tip: tap Share, then Add to Home Screen, and use the app from there. On iPhone the Home Screen app keeps its own saved progress, separate from Safari.";
  const n = sessionsNotBackedUp();
  if (n >= BACKUP_EVERY)
    return `${n} sessions aren't in a backup yet. <a href="#options">Back up now</a> (Your data).`;
  return "Progress saves on this device only.";
}

function load() {
  try {
    const d = readStore();
    if (d) {
      ST = completeState(d.state);
      SESS = d.sessions;
    }
    loaded = true;
    keepUnfinishedSession();
    $("status").innerHTML = statusLine();
  } catch {
    $("status").innerHTML =
      'Couldn\'t load your saved progress. <button id="retryLoad" style="min-height:36px;color:var(--ink)">Retry</button>';
    $("retryLoad").onclick = load;
    loaded = false;
  }
  // Ask the browser not to clear our storage under pressure (best effort).
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  renderAll();
}
const liveSess = () => liveSessions(SESS);
function save() {
  if (!loaded) throw new Error("your saved progress hasn't loaded, so nothing was changed.");
  writeStore(ST, SESS);
  if (unsaved) {
    unsaved = false;
    clearRun();
  }
}
/**
 * If the phone closed the app mid-session and it's too late to resume, the blocks already
 * rated are saved as a session cut short on the day they were played. The same goes for
 * starting a new session after a settings change that rules out resuming.
 */
let keptMsg = "";
function keepUnfinishedSession(startingNew = false) {
  const run = readRun();
  if (!run || !run.date || unsaved || (canResume(run) && !startingNew)) return;
  const items = Object.values(run.ratings || {}).filter((it) => it && ST.r[it.id]);
  if (items.length) {
    const before = JSON.stringify({ ST, SESS });
    try {
      recordSession(ST, SESS, {
        date: run.date,
        ts: run.at || pdate(run.date).getTime(),
        mins: Math.round((run.elapsed || 0) / 60),
        complete: false,
        items,
      });
      save();
    } catch {
      ({ ST, SESS } = JSON.parse(before)); // kept for the next try
      return;
    }
    keptMsg = `Your unfinished session from ${fmtDate(run.date)} was saved with ${items.length} rated block${items.length === 1 ? "" : "s"}.`;
  }
  clearRun();
}

// ---------- Notation ----------
/**
 * Draws a pattern into `el`. `scale` overrides the default note size.
 * Returns how many lines of music it took (0 if it was written as text).
 */
function drawNote(el, pat, scale) {
  el.innerHTML = "";
  if (!pat) return 0;
  if (!window.ABCJS) {
    el.innerHTML = `<p class="stk" style="font-size:20px;margin:8px 0">${esc(pat.stick)}</p>`;
    return 0;
  }
  let lines;
  const w = el.clientWidth || 600,
    sc = scale || (w >= 520 ? 1.5 : 1);
  const box = document.createElement("div");
  el.appendChild(box);
  try {
    const [tune] = ABCJS.renderAbc(box, pat.abc, {
      scale: sc,
      foregroundColor: "#111",
      paddingtop: 4,
      paddingbottom: 14,
      paddingleft: 0,
      paddingright: 0,
      staffwidth: Math.max(260, w - 28),
      wrap: { minSpacing: 1.6, maxSpacing: 2.6, preferredMeasuresPerLine: 4 },
    });
    lines = tune.lines.length;
  } catch {
    el.innerHTML = `<p class="stk" style="font-size:20px">${esc(pat.stick)}</p>`;
    return 0;
  }
  const st = document.createElement("div");
  st.className = "stk";
  st.style.cssText = `font-size:${scale ? 14 : 17}px;padding:2px 4px 4px`;
  st.textContent =
    "Sticking: " + pat.stick + (/[lr]/.test(pat.stick) ? "   (lower case = grace note)" : "");
  el.appendChild(st);
  return lines;
}

/** True when the music is so tight that the R/L letters stack up in extra rows. */
function noteCrowded(svg, lines) {
  const rows = new Set(
    [...svg.querySelectorAll("text")]
      .filter((t) => /^[RL]$/.test(t.textContent.trim()))
      .map((t) => Math.round(t.getBBox().y)),
  );
  return rows.size > lines;
}

// ---------- Lesson layout ----------
const PHONE = matchMedia("(max-width: 600px)");
const TEXT_MIN = 15;
const TEXT_MAX = 30;
let fitKey = "";

/**
 * Draws a lesson's music. On phones the card and the notes are the same size in every lesson
 * (set by the screen height); only the few patterns too long for the card are drawn smaller.
 */
function drawLessonNote(pat) {
  const el = $("rNote");
  if (!PHONE.matches || !pat) {
    drawNote(el, pat);
    return;
  }
  el.classList.remove("long");
  const usual = innerHeight >= 700 ? 1.1 : innerHeight >= 620 ? 1 : 0.85;
  /** Draws at `scale`, shrunk by the CSS if that is still too big (abcjs clips scales under 1). */
  const draw = (scale) => {
    const lines = drawNote(el, pat, scale),
      svg = el.querySelector("svg");
    if (!svg) return usual;
    const box = getComputedStyle(el),
      width = el.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight),
      height =
        el.clientHeight -
        parseFloat(box.paddingTop) -
        parseFloat(box.paddingBottom) -
        el.querySelector(".stk").offsetHeight,
      w = +svg.getAttribute("width"),
      h = +svg.getAttribute("height"),
      shrink = Math.min(1, usual / scale, width / w, height / h);
    if (!svg.hasAttribute("viewBox")) svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.style.width = w * shrink + "px";
    svg.style.height = "auto";
    return noteCrowded(svg, lines) ? 0 : scale * shrink;
  };
  const scale = Math.max(1, usual);
  let size = draw(scale);
  // The sticking line repeats the letters under the notes, so a long pattern can use its room.
  // Patterns with grace notes keep it: those letters aren't in the music.
  el.classList.toggle("long", size < usual * 0.95 && !/[lr]/.test(pat.stick));
  if (el.classList.contains("long")) size = draw(scale);
  // A long pattern may take fewer lines, and so end up bigger, when drawn at scale 1.
  if (size < usual * 0.95 && scale > 1 && draw(1) <= size) draw(scale);
}

/** Shows the instructions, cut to `length` characters with a "tap for more" link if needed. */
function showHow(text, length = text.length) {
  const cut = length < text.length;
  $("rInfo").classList.toggle("cut", cut);
  if (!cut) {
    $("rHow").textContent = text;
    return;
  }
  const start = text.slice(0, length).replace(/\s+\S*$/, "");
  $("rHow").innerHTML =
    `${esc(start)}… <button type="button" class="more" aria-haspopup="dialog">tap for more</button>`;
}

/**
 * Phones: sizes the text under the music (`--text`, in px) to fill the space that is left. If it
 * would drop below TEXT_MIN, it is cut short with "tap for more" instead. Every cue of the step
 * is measured, so nothing moves or resizes while you play.
 */
function fitRun() {
  const run = $("run"),
    info = $("rInfo");
  if (!S || run.hidden) return;
  const p = cur();
  const key = [
    S.bi,
    S.pi,
    run.clientWidth,
    run.clientHeight,
    $("runOpts").offsetHeight > 0,
    $("micLive").offsetHeight > 0,
  ].join();
  if (key === fitKey) return;
  const cues = p.segs ? p.segs.list : [],
    cueNow = document.querySelector(".cue-now"),
    cueNext = $("cueNext"),
    isList = Array.isArray(p.how);
  cueNow.style.minHeight = cueNext.style.minHeight = "";
  run.classList.remove("no-prompt", "no-guide");
  run.style.removeProperty("--text");
  if (!isList) showHow(S.how);
  drawLessonNote(S.curPat);

  if (PHONE.matches) {
    const tallest = (el, texts) =>
      Math.max(
        0,
        ...texts.map((html) => {
          el.innerHTML = html;
          return el.offsetHeight;
        }),
      ) + "px";
    const reserveCueRoom = () => {
      cueNow.style.minHeight = cueNext.style.minHeight = "";
      cueNow.style.minHeight = tallest(
        cueNow,
        cues.map(
          (c) => `<span id="cueLab">${esc(c.lab)}</span><span id="cueSub">${esc(c.sub)}</span>`,
        ),
      );
      cueNext.style.minHeight = tallest(
        cueNext,
        cues.map((c) => nextCueText(c, 16)),
      );
    };
    reserveCueRoom();
    const fits = () =>
      info.scrollHeight <= info.clientHeight && run.scrollHeight <= run.clientHeight;
    const fitsAt = (px) => {
      run.style.setProperty("--text", px + "px");
      return fits();
    };
    // Short screens with a crowded step: drop extras until two lines of instructions fit.
    const cramped = () => {
      const pad = getComputedStyle(info);
      const room = info.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom);
      return !fitsAt(TEXT_MIN) && (room < TEXT_MIN * 2.8 || run.scrollHeight > run.clientHeight);
    };
    if (cramped()) run.classList.add("no-prompt");
    if (cramped()) {
      run.classList.add("no-guide");
      reserveCueRoom();
    }
    let size = TEXT_MAX;
    while (size > TEXT_MIN && !fitsAt(size)) size -= 0.5;
    if (!fitsAt(size) && !isList) {
      let low = 0,
        high = S.how.length;
      while (high - low > 1) {
        const mid = (low + high) >> 1;
        showHow(S.how, mid);
        if (fits()) low = mid;
        else high = mid;
      }
      showHow(S.how, low);
    }
  }

  info.scrollTop = 0;
  if (p.segs) {
    S.cueKey = S.cueNx = S.envFor = null;
    drawCue(p, S.pb || 0);
  }
  fitKey = key;
}
$("rInfo").addEventListener("click", () => {
  if (!$("rInfo").classList.contains("cut")) return;
  $("howAllTitle").textContent = $("rTitle").textContent + " · " + cur().name;
  $("howAllText").textContent = S.how;
  $("howAll").showModal();
});
$("howAllClose").onclick = () => $("howAll").close();
$("howAll").addEventListener("click", (e) => {
  if (e.target === $("howAll")) $("howAll").close(); // a tap outside the text
});
new ResizeObserver(fitRun).observe($("run"));
["runOpts", "micLive"].forEach((id) => new ResizeObserver(fitRun).observe($(id)));
// Text measured before its font arrived has the wrong size.
document.fonts.addEventListener("loadingdone", () => {
  fitKey = "";
  fitRun();
});

/** Runs only while the metronome does, to save battery. */
let pulsing = false;
function pulseLoop() {
  const p = $("pulse");
  pulsing = A.on;
  if (!pulsing) {
    p.className = "";
    return;
  }
  requestAnimationFrame(pulseLoop);
  const b = bAt(A.ctx.currentTime),
    rel = b - A.ci,
    fr = b - Math.floor(b);
  if (rel < 0) p.className = b >= 0 && fr < 0.25 ? "one" : "";
  else
    p.className =
      fr < 0.18 && A.click && !gapOff(rel)
        ? isDownbeat(Math.floor(rel + 1e-6))
          ? "one"
          : "on"
        : "";
  if (S && S.running && A.ctx.state === "running") uiBeat(b, rel);
}
function uiBeat(b, rel) {
  const run = $("run");
  if (rel < 0) {
    run.classList.add("counting");
    $("rClock").textContent = String(Math.min(A.ci, Math.max(1, Math.floor(b) + 1)));
    $("bpmWord").textContent = "count-in";
    return;
  }
  if (run.classList.contains("counting")) {
    run.classList.remove("counting");
    $("bpmWord").textContent = "BPM";
    $("rClock").textContent = mmss(S.left);
  }
  const p = cur();
  if (p.segs) {
    S.pb = A.off + rel;
    drawCue(p, S.pb);
  }
}
function drawEnv(sg) {
  const svg = $("cueEnv"),
    W = svg.clientWidth || 320,
    H = svg.clientHeight || 64,
    T = sg.list.reduce((a, s) => a + s.n, 0),
    y = (l) => H - 4 - l * (H - 22);
  let x = 0,
    pts = [`0,${H - 4}`],
    lab = "";
  sg.list.forEach((s) => {
    const x0 = (x / T) * W,
      x1 = ((x + s.n) / T) * W,
      a = s.lv != null ? s.lv : s.from,
      c = s.lv != null ? s.lv : s.to;
    pts.push(`${x0},${y(a)}`, `${x1},${y(c)}`);
    lab += `<text x="${(x0 + x1) / 2}" y="11" text-anchor="middle">${esc(s.short || s.lab)}</text><line x1="${x1}" x2="${x1}" y1="14" y2="${H - 4}" stroke="#303038"/>`;
    x += s.n;
  });
  pts.push(`${W},${H - 4}`);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.dataset.w = W;
  svg.innerHTML = `<polygon points="${pts.join(" ")}" fill="#5a1520" stroke="#d3122f" stroke-width="2"/>${lab}<line id="cueHead" x1="0" x2="0" y1="14" y2="${H - 1}" stroke="#fff" stroke-width="3"/>`;
}
const nextCueText = (cue, beats) =>
  `Next: <b>${esc(cue.lab)}</b> in ${beats} beat${beats > 1 ? "s" : ""}`;
function drawCue(p, pb) {
  const sg = p.segs,
    a = segAt(sg, pb),
    s = a.seg,
    L = sg.list,
    key = a.i + "|" + S.bi + "." + S.pi;
  if (S.cueKey !== key) {
    S.cueKey = key;
    $("cueLab").textContent = s.lab;
    $("cueSub").textContent = s.sub || "";
    if (!sg.dyn)
      $("cueChips").innerHTML = L.map(
        (q, i) => `<span class="${i === a.i ? "cur" : ""}">${esc(q.lab)}</span>`,
      ).join("");
    if (s.pat && S.curPat !== s.pat) {
      S.curPat = s.pat;
      drawLessonNote(s.pat);
    }
  }
  if (sg.dyn) $("cueLab").style.color = segLv(a) > 0.62 ? "#ff4a63" : "var(--steel)";
  let nx = "";
  if (a.left !== Infinity && (sg.repeat || a.i < L.length - 1)) {
    const n = Math.max(1, Math.ceil(a.left - 1e-6)),
      q = L[(a.i + 1) % L.length];
    nx = nextCueText(q, n);
    $("cueNext").classList.toggle("soon", n <= 4);
  }
  if (S.cueNx !== nx) {
    S.cueNx = nx;
    $("cueNext").innerHTML = nx;
  }
  if (sg.dyn) {
    if (S.envFor !== p) {
      S.envFor = p;
      drawEnv(sg);
    }
    const T = L.reduce((m, q) => m + q.n, 0),
      hd = $("cueHead");
    if (hd) {
      const X = ((Math.max(0, pb) % T) / T) * (+$("cueEnv").dataset.w || 320);
      hd.setAttribute("x1", X);
      hd.setAttribute("x2", X);
    }
  }
}

// ---------- Session runner ----------
let S = null,
  wake = null;
function lockScreen() {
  try {
    if (wake && !wake.released) return;
    navigator.wakeLock &&
      navigator.wakeLock
        .request("screen")
        .then((w) => (wake = w))
        .catch(() => {});
  } catch {
    // best effort
  }
}
function startSession(saved) {
  keptMsg = "";
  ctxOn();
  A.sub = +$("oSub").value;
  A.play = $("oPat").checked && !micActive();
  const date = saved ? saved.date : today();
  S = {
    date,
    plan: makePlan(ST, date),
    bi: 0,
    pi: 0,
    left: 0,
    running: true,
    adj: 0,
    ratings: {},
    last: performance.now(),
    elapsed: 0,
    curPat: null,
    micB: {},
  };
  S.total = S.plan.reduce((a, b) => a + b.secs, 0);
  $("pre").hidden = true;
  $("done").hidden = true;
  $("rate").hidden = true;
  $("run").hidden = false;
  document.body.classList.add("running");
  lockScreen();
  S.iv = setInterval(runTick, 200);
  window.scrollTo(0, 0);
  if (saved && saved.bi < S.plan.length) {
    Object.assign(S, {
      bi: saved.bi,
      pi: Math.min(saved.pi, S.plan[saved.bi].phases.length - 1),
      ratings: saved.ratings || {},
      elapsed: saved.elapsed || 0,
      micB: saved.micB || {},
      adj: saved.adj || 0,
    });
    if (saved.rate) {
      S.running = false;
      showRate();
      return;
    }
    enterPhase();
    S.left = saved.left;
    S.adj = saved.adj || 0; // entering a block's first step resets it
    S.pb = saved.pb || 0;
    setPaused(true);
    showBpm();
    $("rClock").textContent = mmss(S.left);
    if (cur().segs) drawCue(cur(), S.pb);
  } else {
    enterPhase();
    setPaused(true);
  }
  micEnsure();
  micDraw();
  saveRun();
}
function saveRun() {
  if (!S) return;
  try {
    localStorage.setItem(
      RUN_KEY,
      JSON.stringify({
        date: S.date,
        at: Date.now(),
        bi: S.bi,
        pi: S.pi,
        left: S.left,
        adj: S.adj,
        pb: S.pb || 0,
        ratings: S.ratings,
        elapsed: S.elapsed,
        rate: !$("rate").hidden,
        mins: practiceMinutes(ST),
        weak: ST.weakHand || "",
        plan: planKey(S.plan),
        micB: S.micB,
      }),
    );
  } catch {
    // best effort
  }
}
function clearRun() {
  try {
    localStorage.removeItem(RUN_KEY);
  } catch {
    // best effort
  }
}
function readRun() {
  try {
    return JSON.parse(localStorage.getItem(RUN_KEY) || "null");
  } catch {
    return null;
  }
}
/** Resumable the same day, or shortly after midnight. */
const RESUME_MS = 3 * 60 * 60 * 1000;
const canResume = (run) => run.date === today() || Date.now() - (run.at || 0) < RESUME_MS;
function savedRun() {
  const r = readRun();
  // A resume only fits the plan it was saved with.
  const samePlan =
    r &&
    (r.mins || 30) === practiceMinutes(ST) &&
    (r.weak == null || r.weak === (ST.weakHand || "")) &&
    r.plan === planKey(makePlan(ST, r.date));
  return samePlan && canResume(r) ? r : null;
}
function pausedText(p) {
  if (S.left >= p.secs - 0.05)
    return p.bpm ? "Ready? Tap Play for a 4-beat count-in." : "Ready? Tap Play to start the timer.";
  return p.bpm ? "Paused. Tap Play for a 4-beat count-in." : "Paused. Tap Play when you're ready.";
}
/** An untouched step with music can be heard before it's played; later the button restarts it. */
const canHear = () => {
  const c = cur();
  return !S.running && !!c.bpm && S.left >= c.secs - 0.05;
};
function drawHear() {
  $("bBack").textContent = A.demo ? "Stop" : canHear() ? "Hear it" : "Restart";
  $("rPaused").textContent = A.demo ? "Listen first, then tap Play to join in." : pausedText(cur());
}
function stopDemo() {
  if (!A.demo) return;
  A.demo = false;
  A.play = $("oPat").checked && !micActive();
  A.gap = !!cur().gap;
  mStop();
}
/** Plays the step's music with the click, without running the step. */
function startDemo() {
  const c = cur();
  A.demo = A.play = true;
  A.gap = false;
  mStart(phaseBpm(c, 0), S.curPat || c.pat);
  drawHear();
}
function setPaused(p) {
  if (!S) return;
  stopDemo();
  S.running = !p;
  S.last = performance.now();
  $("bPause").textContent = p ? "Play" : "Pause";
  $("run").classList.toggle("paused", p);
  $("run").classList.remove("counting");
  const c = cur();
  if (p) {
    mStop();
    micPause();
    saveRun();
    $("rClock").textContent = mmss(S.left);
    if (c.bpm) $("bpmWord").textContent = "BPM";
  } else {
    S.endAt = null;
    micEnsure();
    micStepStart();
    if (c.bpm) {
      const b = phaseBpm(c, c.secs - S.left),
        off = wholeBars(c, S.pb || 0);
      S.pb = off;
      mStart(b, c.pat, 4, c.segs, off);
      S.ciUntil = performance.now() + (4 * 60000) / b + 150;
    }
    lockScreen();
  }
  drawHear();
}
/** Beats to resume from: back to the last point where the bar and the pattern both start. */
function wholeBars(p, pb) {
  const at = p.segs ? segAt(p.segs, pb) : { into: pb },
    unit = cycleBeats((at.seg && at.seg.pat) || p.pat);
  return Math.max(0, Math.round(pb - at.into + Math.floor(at.into / unit + 1e-6) * unit));
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (S && S.running) setPaused(true);
  } else if (!S && loaded && $("done").hidden && shownDate !== today()) {
    // The app stayed open overnight: show the new day.
    keepUnfinishedSession();
    renderAll();
  }
});
document.addEventListener("keydown", (e) => {
  if (
    e.key === " " &&
    S &&
    $("rate").hidden &&
    !/INPUT|SELECT|BUTTON|SUMMARY/.test(e.target.tagName)
  ) {
    e.preventDefault();
    setPaused(S.running);
  }
});
const cur = () => S.plan[S.bi].phases[S.pi];
function phaseBpm(p, elapsed) {
  if (!p.bpm) return 0;
  let b = p.bpm;
  if (p.sweep) {
    const fr = Math.min(1, elapsed / p.secs),
      k = 1 - Math.abs(1 - 2 * fr);
    b = p.sweep[0] + (p.sweep[1] - p.sweep[0]) * k;
  }
  return clampB(b + S.adj);
}
function enterPhase() {
  const p = cur(),
    blk = S.plan[S.bi];
  S.left = p.secs;
  S.pb = 0;
  S.endAt = null;
  S.cueKey = null;
  S.cueNx = null;
  S.envFor = null;
  if (S.pi === 0) S.adj = 0;
  stopDemo();
  A.gap = !!p.gap;
  A.click = !!p.bpm;
  mStop();
  const np = (p.segs && segAt(p.segs, 0).seg.pat) || p.pat;
  S.curPat = np;
  $("run").classList.toggle("no-music", !np);
  $("cue").hidden = !p.segs;
  $("cueEnv").toggleAttribute("hidden", !(p.segs && p.segs.dyn));
  $("cueChips").hidden = !(p.segs && !p.segs.dyn);
  $("cueLab").style.color = "";
  if (p.segs) drawCue(p, 0);
  $("rBlock").textContent =
    (blk.kind === "rud" ? blk.role + " · " : "") + "Block " + (S.bi + 1) + " of " + S.plan.length;
  $("rTitle").textContent = blk.title;
  $("rPhase").textContent = p.name + " · " + mmss(p.secs);
  $("howAll").close();
  S.how =
    p.how +
    (blk.kind === "rud" && S.pi === 0 ? " " + (TIP_ID[blk.id] || TIP[byId[blk.id].fam]) : "");
  // Extras go on the block's first step without a guide, which has room for them.
  if (blk.kind === "rud" && p === blk.phases.find((q) => !q.segs))
    S.how = [`Count: ${countOf(p.pat)}.`, S.how, lastNote(blk.id)].filter(Boolean).join(" ");
  if (Array.isArray(p.how))
    $("rHow").innerHTML = `<ol>${p.how.map((step) => `<li>${esc(step)}</li>`).join("")}</ol>`;
  $("rSteps").innerHTML = p.steps
    ? p.steps
        .map(
          (b, i) => `<span class="${i === p.step ? "cur" : i < p.step ? "done" : ""}">${b}</span>`,
        )
        .join("")
    : p.sweep
      ? `<span>${p.sweep[0]}</span><span class="cur">↗ ${p.sweep[1]} ↘</span><span>${p.sweep[0]}</span>`
      : p.gap
        ? `<span class="cur">${barBeats(p.pat)} on · ${barBeats(p.pat)} silent</span>`
        : "";
  let nx = "";
  let bi = S.bi,
    pi = S.pi + 1;
  while (!nx && bi < S.plan.length) {
    if (pi >= S.plan[bi].phases.length) {
      bi++;
      pi = 0;
      continue;
    }
    const q = S.plan[bi].phases[pi];
    nx = (bi !== S.bi ? S.plan[bi].title + ": " : "") + q.name + " (" + mmss(q.secs) + ")";
  }
  $("rNext").textContent = nx ? "Up next: " + nx : "Last step!";
  $("rPaused").textContent = pausedText(p);
  showBpm();
  $("rClock").textContent = mmss(S.left);
  fitKey = "";
  fitRun();
}
/** The last time a rudiment was rated, if ever. */
const lastItem = (id) =>
  liveSess()
    .flatMap((s) => s.items || [])
    .findLast((i) => i.id === id);
function lastNote(id) {
  const note = lastItem(id)?.note;
  return note ? `Your last note: “${shorten(note, 120)}”` : "";
}
const shorten = (s, n) => (s.length > n ? s.slice(0, n).trimEnd() + "…" : s);
function showBpm() {
  const p = cur(),
    b = phaseBpm(p, p.secs - S.left);
  $("rBpm").textContent = p.bpm ? b : "—";
  $("bpmWord").textContent = p.bpm ? "BPM" : "no click";
  $("bm").disabled = $("bp").disabled = !p.bpm;
}
function runTick() {
  const now = performance.now();
  let dt = (now - S.last) / 1000;
  S.last = now;
  if (!S.running) return;
  if (dt > 1.5) dt = 0;
  if (
    A.on &&
    A.ci &&
    (A.ctx && A.ctx.state === "running" ? bAt(A.ctx.currentTime) < A.ci : now < S.ciUntil)
  )
    return; // counting in: the step's timer waits
  if ((S.saveT = (S.saveT || 0) + dt) > 3) {
    S.saveT = 0;
    saveRun();
  }
  S.left -= dt;
  S.elapsed += dt;
  const p = cur();
  if (p.sweep && A.on) mBpm(phaseBpm(p, p.secs - S.left));
  $("rClock").textContent = mmss(S.left);
  $("rBar").style.width = Math.min(100, (S.elapsed / S.total) * 100) + "%";
  if (p.sweep || !S.shown || S.shown !== S.bi + "." + S.pi) {
    S.shown = S.bi + "." + S.pi;
    showBpm();
  }
  if (S.left <= 0) {
    if (A.on && A.ctx && A.ctx.state === "running") {
      const rel = bAt(A.ctx.currentTime) - A.ci;
      if (S.endAt == null) {
        const { pat, into } = placeAt(Math.max(0, rel - 0.05)),
          unit = cycleBeats(pat);
        S.endAt = Math.round(rel - 0.05 - into + Math.ceil(into / unit) * unit);
        $("bpmWord").textContent = "finish the bar";
      }
      if (rel < S.endAt - 0.02) return;
    }
    nextPhase();
  }
}
function nextPhase() {
  const blk = S.plan[S.bi];
  if (S.pi < blk.phases.length - 1) {
    S.pi++;
    chime();
    enterPhase();
    setPaused(true);
    window.scrollTo(0, 0);
    return;
  }
  chime();
  if (blk.kind === "rud") {
    S.running = false;
    mStop();
    showRate();
    saveRun();
    return;
  }
  advanceBlock();
}
function advanceBlock() {
  if (S.endAfterRate) {
    finish(false);
    return;
  }
  if (S.bi < S.plan.length - 1) {
    S.bi++;
    S.pi = 0;
    $("run").hidden = false;
    $("rate").hidden = true;
    enterPhase();
    setPaused(true);
    window.scrollTo(0, 0);
  } else finish(true);
}
let pick = 0;
function showRate() {
  const blk = S.plan[S.bi],
    played = clampB(blk.bpm + S.adj);
  stopDemo();
  $("run").hidden = true;
  $("rate").hidden = false;
  pick = 0;
  $("rateBlk").textContent = blk.role + " · working tempo " + played + " BPM";
  $("rateTempo").textContent = played;
  $("rateTitle").textContent = "How did " + blk.title + " go?";
  [...$("rbtns").children].forEach((b) => b.setAttribute("aria-pressed", "false"));
  $("noteIn").value = "";
  $("rateGo").disabled = true;
  const mic = summarize(S.micB && S.micB[S.bi]);
  $("rateMicBox").hidden = !mic;
  $("rateMic").innerHTML = mic ? "<b>Mic timing:</b> " + esc(summaryText(mic)) : "";
  $("rateMicSkip").checked = false;
  $("rateGo").textContent =
    S.bi < S.plan.length - 1 ? "Continue to " + S.plan[S.bi + 1].title : "Finish";
  window.scrollTo(0, 0);
}
$("rbtns").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  pick = +b.dataset.r;
  [...$("rbtns").children].forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  // You played it clean but the mic heard otherwise: trust your ears and drop the mic numbers.
  $("rateMicSkip").checked = pick === 3 && looksOff(summarize(S.micB && S.micB[S.bi]));
  $("rateGo").disabled = false;
});
// top (fastest clean BPM): a clean rating logs the block's working tempo as it was played.
// adj: how far the player moved the tempo off the plan with the - and + buttons.
$("rateGo").onclick = () => {
  const blk = S.plan[S.bi],
    note = $("noteIn").value.trim().slice(0, 500),
    it = {
      id: blk.id,
      bpm: blk.bpm,
      rating: pick,
      top: pick === 3 ? clampB(blk.bpm + S.adj) : 0,
    };
  if (note) it.note = note;
  if (S.adj) it.adj = S.adj;
  const mic = summarize(S.micB && S.micB[S.bi]);
  if (mic && MIC.enabled && !$("rateMicSkip").checked) it.mic = mic;
  S.ratings[S.bi] = it;
  ctxOn();
  advanceBlock();
};
$("bOpts").onclick = () => {
  const open = $("runOpts").hidden;
  $("runOpts").hidden = !open;
  $("bOpts").setAttribute("aria-expanded", String(open));
};
$("bPause").onclick = () => {
  if (S) setPaused(S.running);
};
$("bSkip").onclick = () => {
  if (!S) return;
  nextPhase();
};
$("bBack").onclick = () => {
  if (!S) return;
  if (A.demo) return setPaused(true);
  if (canHear()) return startDemo();
  S.left = cur().secs;
  S.pb = 0;
  S.endAt = null;
  S.cueKey = null;
  S.cueNx = null;
  setPaused(true);
  showBpm();
  if (cur().segs) drawCue(cur(), 0);
};
$("bEnd").onclick = () => {
  if (!S) return;
  setPaused(true);
  $("endAsk").showModal();
};
$("endNo").onclick = () => $("endAsk").close();
$("endYes").onclick = () => {
  $("endAsk").close();
  if (!S) return;
  const blk = S.plan[S.bi];
  if (blk.kind === "rud" && S.pi > 0 && !S.ratings[S.bi]) {
    S.endAfterRate = true;
    S.running = false;
    mStop();
    showRate();
    $("rateGo").textContent = "Finish";
    return;
  }
  finish(false);
};
function nudgeTempo(by) {
  if (!S) return;
  const p = cur();
  if (clampB(p.bpm + S.adj + by) !== p.bpm + S.adj + by) return; // the metronome's limit
  S.adj += by;
  if (A.on) mBpm(phaseBpm(p, p.secs - S.left));
  showBpm();
}
$("bm").onclick = () => nudgeTempo(-2);
$("bp").onclick = () => nudgeTempo(2);
$("oPat").onchange = (e) => (A.play = e.target.checked && !micActive());
$("oSub").onchange = (e) => {
  A.sub = +e.target.value;
  if (A.on) A.next = Math.ceil(A.sched);
};

function finish(complete) {
  stopDemo();
  clearInterval(S.iv);
  mStop();
  micClose();
  document.body.classList.remove("running");
  try {
    wake && wake.release();
  } catch {
    // best effort
  }
  $("run").hidden = true;
  $("rate").hidden = true;
  $("done").hidden = false;
  const items = Object.values(S.ratings);
  const mins = Math.round(S.elapsed / 60);
  if (!items.length) {
    clearRun();
    $("doneTitle").textContent = "Session ended";
    $("doneMsg").textContent = "Nothing was rated, so nothing changes for tomorrow.";
    $("doneRes").innerHTML = "";
    $("saveMsg").textContent = "";
    S = null;
    micDraw();
    return;
  }
  const { unlocked } = recordSession(ST, SESS, {
    date: S.date,
    ts: Date.now(),
    mins,
    complete,
    items,
  });
  unsaved = true;
  $("doneTitle").textContent = complete ? "Session complete" : "Session saved early";
  $("doneMsg").textContent =
    (unlocked
      ? `New rudiment unlocked: ${byId[unlocked].name}. It becomes tomorrow's focus. `
      : "") + `${mins} minutes practiced.`;
  $("doneRes").innerHTML = items
    .map((it) => {
      const r = ST.r[it.id];
      return `<div><span><b>${esc(byId[it.id].name)}</b> · ${RLAB[it.rating]}${it.mic ? `<br><span class="mute small">${esc(summaryShort(it.mic))}</span>` : ""}</span><span class="mute">next time ${r.bpm} BPM</span></div>`;
    })
    .join("");
  S = null;
  micDraw();
  doSave();
}
function doSave() {
  $("saveMsg").textContent = "Saving…";
  $("saveRetry").hidden = true;
  try {
    save();
    $("saveMsg").textContent = "Saved on this device.";
    $("status").innerHTML = statusLine();
  } catch {
    $("saveMsg").textContent = "Couldn't save yet. Keep the app open and try again.";
    $("saveRetry").hidden = false;
    $("saveRetry").onclick = doSave;
  }
}
$("doneOk").onclick = () => {
  $("done").hidden = true;
  $("pre").hidden = false;
  renderAll();
};
$("startBtn").onclick = () => {
  const run = !unsaved && savedRun();
  if (run) return startSession(run); // "Start over" in the banner discards it
  keepUnfinishedSession(true);
  startSession();
};

// ---------- Render: today ----------
/** Last rating and note for a plan card. */
function lastTime(id) {
  const it = lastItem(id);
  if (!it) return "";
  const note = it.note ? ` · “${esc(shorten(it.note, 120))}”` : "";
  return `<div class="small mute">Last time: ${RLAB[it.rating]}${note}</div>`;
}
function renderToday() {
  const t = (shownDate = today()),
    done = ST.days.includes(t);
  const dayN = ST.days.length + (done ? 0 : 1);
  const plan = makePlan(ST, t);
  const ban = $("banner");
  if (done) {
    ban.hidden = false;
    ban.textContent =
      "Today's session is done. Here's tomorrow's plan, built from today's ratings. You can run it again now if you want extra practice.";
  } else if (!SESS.length && !ST.days.length && loaded) {
    ban.hidden = false;
    ban.innerHTML =
      "<b>Coming from the Claude version?</b> Bring your progress over first: Options › Your data › Restore." +
      (isIOS() && !installed()
        ? " Add this app to your Home Screen before you restore, and restore from there: on iPhone the Home Screen app keeps its own data."
        : "") +
      '<div class="go"><a class="btn" href="#options" id="goRestore">Restore my progress</a></div>';
    $("goRestore").onclick = () => setTimeout(openRestore, 0);
  } else ban.hidden = true;
  if (keptMsg) {
    ban.hidden = false;
    ban.textContent = keptMsg + (done ? " " + ban.textContent : "");
  }
  const sr = !S && loaded && !unsaved && savedRun();
  if (sr) {
    ban.hidden = false;
    ban.innerHTML = `<b>You have a session in progress</b> (block ${sr.bi + 1} of ${plan.length}${sr.rate ? ", waiting for your rating" : ", " + mmss(sr.left) + " left in this step"}).<div class="go"><button class="primary" id="resumeBtn">Resume session</button><button id="discardBtn">Start over</button></div>`;
    $("resumeBtn").onclick = () => startSession(sr);
    $("discardBtn").onclick = () => {
      clearRun();
      renderToday();
    };
  }
  $("dayTitle").textContent =
    (done ? "Tomorrow · Day " + (dayN + 1) : "Day " + dayN) + ` · ${practiceMinutes(ST)} minutes`;
  const f = focusId(ST, t);
  $("dayMeta").textContent =
    `${ST.unlocked} of 40 rudiments unlocked · current focus: ${byId[f].name}`;
  $("tl").innerHTML = plan
    .map(
      (b) =>
        `<i class="${b.kind === "rud" ? "" : "w"}" style="flex:${b.secs}" title="${esc(b.title)}"></i>`,
    )
    .join("");
  $("plan").innerHTML = plan
    .map(
      (b) =>
        `<div class="blk ${b.kind === "rud" ? "r" : ""}"><div class="num">${Math.round(b.secs / 60)} min${b.kind === "rud" ? " · " + esc(b.role) : ""}</div><h3>${esc(b.title)}</h3>${b.kind === "rud" ? `<div class="stk">${esc(byId[b.id].stick)}</div><div class="small"><b>${b.bpm} BPM</b> working tempo</div>${lastTime(b.id)}` : ""}<ul>${b.phases
          .filter((p) => !p.steps || p.step === 0)
          .map(
            (p) =>
              `<li>${esc(p.name)}${p.steps ? " " + p.steps.join(" → ") : p.sweep ? " " + p.sweep[0] + " ↔ " + p.sweep[1] : ""}</li>`,
          )
          .join("")}</ul></div>`,
    )
    .join("");
  $("startBtn").disabled = !loaded;
  $("startBtn").textContent = sr ? "Resume session" : done ? "Practice again" : "Start session";
  $("sub").textContent = fmtDate(t);
}

// ---------- Render: progress ----------
function renderOptions() {
  $("weakSel").value = ST.weakHand || "";
  $("minSel").value = practiceMinutes(ST);
  $("minVal").textContent = practiceMinutes(ST) + " min";
}
function renderProgress() {
  const ids = unlockedIds(ST),
    t = today();
  const clean = ids.filter((id) => ST.r[id].clean > 0).length;
  $("stats").innerHTML = [
    [ST.sessions, "sessions"],
    [streak(ST.days, t), "day streak"],
    [ST.minutes, "minutes"],
    [ST.unlocked + "<em>/40</em>", "rudiments unlocked"],
    [clean, "played clean at least once"],
  ]
    .map(
      ([n, l]) =>
        `<div class="card stat"><div class="num">${n}</div><div class="mute small">${l}</div></div>`,
    )
    .join("");
  const cal = [];
  for (let i = 27; i >= 0; i--) {
    const d = pdate(t);
    d.setDate(d.getDate() - i);
    const s = dstr(d);
    cal.push(
      `<i class="${ST.days.includes(s) ? "on" : ""} ${i === 0 ? "today" : ""}" title="${s}"></i>`,
    );
  }
  $("cal").innerHTML = cal.join("");
  const sel = $("chSel"),
    prev = sel.value;
  sel.innerHTML = ids.map((id) => `<option value="${id}">${esc(byId[id].name)}</option>`).join("");
  sel.value = prev && ids.includes(+prev) ? prev : String(focusId(ST, t));
  drawChart();
  const mx = Math.max(120, ...ids.map((id) => Math.max(ST.r[id].bpm, ST.r[id].best || 0))) * 1.05;
  $("bars").innerHTML = ids
    .map((id) => {
      const r = ST.r[id];
      return `<div class="brow"><span>${esc(byId[id].name)}</span><div class="btrack"><i style="width:${(r.bpm / mx) * 100}%"></i>${r.best ? `<b style="left:calc(${(r.best / mx) * 100}% - 1px)"></b>` : ""}</div><span class="num">${r.bpm}${r.best ? ` <span class="mute small">/ ${r.best}</span>` : ""}</span></div>`;
    })
    .join("");
}
function drawChart() {
  const svg = $("chart"),
    id = +$("chSel").value,
    W = svg.clientWidth || 600,
    H = 280,
    m = { l: 40, r: 12, t: 12, b: 28 };
  const pts = liveSess()
    .filter((s) => s.items)
    .flatMap((s) =>
      s.items
        .filter((i) => i.id === id)
        .map((i) => ({ d: s.date, bpm: i.bpm, top: i.top, r: i.rating })),
    );
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  if (pts.length < 2) {
    svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">${pts.length ? "One session logged. The chart fills in after the next one." : "No sessions logged for this rudiment yet."}</text>`;
    $("chNote").textContent = "";
    return;
  }
  const vals = pts.flatMap((p) => [p.bpm, p.top || p.bpm]);
  let lo = Math.floor((Math.min(...vals) - 6) / 10) * 10,
    hi = Math.ceil((Math.max(...vals) + 6) / 10) * 10;
  const x = (i) => m.l + (W - m.l - m.r) * (pts.length === 1 ? 0.5 : i / (pts.length - 1)),
    y = (v) => m.t + (H - m.t - m.b) * (1 - (v - lo) / (hi - lo));
  let g = "";
  for (let v = lo; v <= hi; v += 10)
    g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  const every = Math.ceil(pts.length / Math.max(2, Math.floor(W / 80))),
    last = pts.length - 1;
  pts.forEach((p, i) => {
    if ((i % every === 0 && last - i >= every * 0.7) || i === last)
      g += `<text x="${x(i)}" y="${H - 8}" text-anchor="${i === 0 ? "start" : i === pts.length - 1 ? "end" : "middle"}">${pdate(p.d).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</text>`;
  });
  g += `<polyline fill="none" stroke="var(--steel)" stroke-width="3" points="${pts.map((p, i) => x(i) + "," + y(p.bpm)).join(" ")}"/>`;
  pts.forEach((p, i) => {
    g += `<circle cx="${x(i)}" cy="${y(p.bpm)}" r="4" fill="var(--steel)"/>`;
    if (p.top) g += `<circle cx="${x(i)}" cy="${y(p.top)}" r="5" fill="var(--red)"/>`;
  });
  svg.innerHTML = g;
  $("chNote").textContent =
    `${pts.length} sessions · working tempo ${pts[0].bpm} → ${ST.r[id].bpm} BPM`;
}
$("chSel").onchange = drawChart;
const ro = new ResizeObserver(() => {
  if (!$("v-progress").hidden) drawChart();
});
ro.observe($("chart"));

// ---------- Render: library ----------
let libPlaying = null;
function renderLib() {
  const pos = {},
    focus = focusId(ST, today());
  ORDER.forEach((id, i) => (pos[id] = i));
  $("lib").innerHTML = Object.keys(FAM)
    .map(
      (f) =>
        `<h3 class="fam">${FAM[f]}</h3><div class="rlist">${RUD.filter((r) => r[2] === f)
          .map((r) => {
            const id = r[0],
              st = ST.r[id],
              un = pos[id] < ST.unlocked,
              isF = id === focus;
            const chip = isF
              ? '<span class="chip f">Focus</span>'
              : un
                ? `<span class="chip a">${st.bpm} BPM</span>`
                : `<span class="chip">Unlocks ${ordinal(pos[id] - ST.unlocked + 1)} in line</span>`;
            return `<details class="ru" data-id="${id}"><summary><span class="num">${id}</span><span><b>${esc(byId[id].name)}</b><br><span class="stk">${esc(byId[id].stick)}</span></span>${chip}</summary><div class="rbody"><div class="notation"></div><p class="small" style="margin:0"><b>Count:</b> ${esc(countOf(byId[id]))}</p><p class="small" style="margin:0">${esc(TIP_ID[id] || TIP[f])}</p><div class="go"><button class="hear">Hear it at ${un ? st.bpm : byId[id].start} BPM</button>${un && st.best ? `<span class="mute small">Fastest clean: ${st.best} BPM · ${st.n} sessions</span>` : ""}</div></div></details>`;
          })
          .join("")}</div>`,
    )
    .join("");
}
const ordinal = (n) =>
  n === 1
    ? "next"
    : n + (n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th");
$("lib").addEventListener(
  "toggle",
  (e) => {
    const d = e.target;
    if (d.tagName !== "DETAILS") return;
    const id = +d.dataset.id;
    if (d.open) drawNote(d.querySelector(".notation"), byId[id]);
    else if (libPlaying === id) {
      mStop();
      libPlaying = null;
      d.querySelector(".hear").textContent = d
        .querySelector(".hear")
        .textContent.replace("Stop", "Hear it at");
    }
  },
  true,
);
$("lib").addEventListener("click", (e) => {
  const b = e.target.closest(".hear");
  if (!b || S) return;
  const id = +b.closest("details").dataset.id;
  document
    .querySelectorAll(".hear")
    .forEach((x) => (x.textContent = x.textContent.replace("Stop", "Hear it at")));
  if (libPlaying === id) {
    mStop();
    libPlaying = null;
    return;
  }
  const st = ST.r[id],
    bpm = st && ORDER.indexOf(id) < ST.unlocked ? st.bpm : byId[id].start;
  A.play = true;
  A.gap = false;
  A.click = true;
  A.sub = 1;
  mStart(bpm, byId[id]);
  libPlaying = id;
  b.textContent = b.textContent.replace("Hear it at", "Stop");
});

// ---------- Your data: export, backup and restore ----------
function exportJson() {
  const startDate = [...ST.days].sort()[0] || null;
  return backupJson({ state: ST, sessions: SESS, startDate, order: ORDER });
}
/** Saves a file: the share sheet on iPhone, a download elsewhere. Resolves to true if handed over. */
async function doDownload(name, data, type) {
  const msg = $("dataMsg");
  const blob = new Blob([data], { type });
  const file = new File([blob], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      msg.textContent = "Done. Keep the file somewhere safe, like iCloud Drive.";
      return true;
    } catch (e) {
      if (e && e.name === "AbortError") {
        msg.textContent = "Cancelled.";
        return false;
      }
      // sharing failed: fall back to a download
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 4000);
  msg.textContent = "Downloaded " + name + ".";
  return true;
}
$("dlCsv").onclick = () =>
  doDownload(`rudiment-coach-sessions-${today()}.csv`, exportCsv(SESS), "text/csv");
$("dlJson").onclick = async () => {
  const sessions = SESS.length;
  if (
    !(await doDownload(`rudiment-coach-backup-${today()}.json`, exportJson(), "application/json"))
  )
    return;
  noteBackup(sessions);
  $("status").innerHTML = statusLine();
};

// Restore: from a backup file, or the Copy data text of either version.
let pending = null;
function openRestore() {
  $("restoreBox").hidden = false;
  $("restoreBox").scrollIntoView({ block: "start" });
}
function restoreMsg(t, bad) {
  $("restoreMsg").textContent = t;
  $("restoreMsg").classList.toggle("bad", !!bad);
}
function preview(text) {
  pending = null;
  $("restoreGo").hidden = true;
  try {
    pending = parseBackup(text);
  } catch (e) {
    restoreMsg(e.message, true);
    return;
  }
  const here = liveSess().length;
  restoreMsg(
    "Found: " +
      describe(pending, (n) => byId[ORDER[n - 1]].name) +
      ". " +
      (here
        ? `This replaces the ${here} session${here === 1 ? "" : "s"} on this device (they're kept as a safety copy).`
        : "Nothing on this device will be lost."),
  );
  $("restoreGo").hidden = false;
}
// Plan settings (saved in the progress, so backups carry them)
function savePlanSetting() {
  try {
    save();
    $("planMsg").textContent = "Saved. Takes effect from your next session.";
  } catch (e) {
    $("planMsg").textContent = "Couldn't save: " + e.message;
  }
  if (!S) renderToday();
}
$("weakSel").onchange = () => {
  const v = $("weakSel").value;
  if (v) ST.weakHand = v;
  else delete ST.weakHand;
  savePlanSetting();
};
$("minSel").oninput = () => ($("minVal").textContent = $("minSel").value + " min");
$("minSel").onchange = () => {
  ST.dailyMinutes = Number($("minSel").value);
  savePlanSetting();
};
$("restoreOpen").onclick = () => {
  $("restoreBox").hidden ? openRestore() : ($("restoreBox").hidden = true);
};
$("restoreCheck").onclick = () => preview($("restoreText").value);
$("restoreFile").onchange = async (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  preview(await f.text());
  e.target.value = "";
};
$("restoreGo").onclick = () => {
  if (!pending || S) return;
  try {
    const prev = localStorage.getItem(STORE_KEY);
    if (prev) localStorage.setItem(PREV_KEY, prev);
    localStorage.removeItem(RUN_KEY);
    ST = completeState(pending.state);
    loaded = true;
    SESS = pending.sessions.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0));
    save();
  } catch (e) {
    restoreMsg("Couldn't restore: " + e.message, true);
    return;
  }
  pending = null;
  $("restoreGo").hidden = true;
  $("restoreText").value = "";
  restoreMsg(
    "Restored. Your plan and progress are back." +
      (ST.weakHand ? "" : " If one hand needs extra work, set it under Plan settings below."),
  );
  $("weakSel").value = ST.weakHand || "";
  noteBackup(SESS.length);
  $("status").innerHTML = statusLine();
  renderAll();
};
$("copyData").onclick = async () => {
  const t = exportText(ST, SESS, today()),
    box = $("copyBox"),
    msg = $("dataMsg");
  try {
    await navigator.clipboard.writeText(t);
    box.hidden = true;
    msg.textContent = "Copied. Paste it into a chat with Claude.";
  } catch {
    box.hidden = false;
    box.value = t;
    box.focus();
    box.select();
    msg.textContent =
      "Your browser blocked automatic copying. The text is selected below; copy it from there.";
  }
};

// ---------- Routing ----------
const VIEWS = ["today", "progress", "rudiments", "options"];
function route() {
  let v = location.hash.slice(1);
  if (!VIEWS.includes(v)) v = "today";
  VIEWS.forEach((n) => {
    $("v-" + n).hidden = n !== v;
    const a = $("t-" + n);
    if (n === v) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  if (v !== "rudiments" && libPlaying) {
    mStop();
    libPlaying = null;
    A.play = $("oPat").checked && !micActive();
    renderLib();
  }
  if (v === "progress") renderProgress();
  if (v === "options") renderOptions();
}
window.addEventListener("hashchange", route);
function renderAll() {
  if (!S) renderToday();
  renderProgress();
  renderLib();
  route();
}
// ---------- Start ----------
initMic({
  session: () => S,
  phase: () => (S ? cur() : null),
  onToggle: (on) => {
    A.play = !on && $("oPat").checked;
    if (on) $("oPat").checked = false;
  },
});
A.onStart = () => {
  if (!pulsing) pulseLoop();
};
load();
initUpdates(
  () => S || unsaved || !$("done").hidden || !$("restoreBox").hidden || MIC.live || libPlaying,
);
