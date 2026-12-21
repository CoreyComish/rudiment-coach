/**
 * Rudiment Coach: daily rudiment practice (10 to 60 minutes) for the practice pad.
 *
 * This module owns the saved progress (ST = state, SESS = sessions), builds each
 * day's plan, runs the timed session, and renders the Today, Progress and
 * Rudiments views. Audio, mic timing and backups live in their own modules.
 */

import { RUD, FAM, TIP, TIP_ID, ORDER, byId, handPart, WARM } from "./rudiments.js";
import { $, esc, dstr, today, pdate, daysBetween, fmtDate, mmss, clampB } from "./util.js";
import { A, ctxOn, mStart, mStop, mBpm, bAt, segAt, segLv, gapOff, chime } from "./audio.js";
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
  readStore,
  writeStore,
  backupJson,
  parseBackup,
  describe,
} from "./backup.js";

// ---------- State ----------
function freshState() {
  const r = {};
  ORDER.slice(0, 3).forEach((id) => (r[id] = newR(id)));
  return { v: 2, unlocked: 3, r, sessions: 0, minutes: 0, days: [] };
}
function newR(id) {
  return { bpm: byId[id].start, best: 0, n: 0, clean: 0, last: 0, lastDate: null };
}
let ST = freshState(),
  SESS = [],
  loaded = false;

// ---------- Storage: on this device only ----------
const installed = () =>
  window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function statusLine() {
  const empty = !SESS.length && !ST.days.length;
  if (isIOS() && !installed())
    return "Tip: tap Share, then Add to Home Screen, and use the app from there. On iPhone the Home Screen app keeps its own saved progress, separate from Safari.";
  return empty
    ? "Progress saves on this device only."
    : "Progress saves on this device only. Download a backup now and then (Options › Your data).";
}

function load() {
  try {
    const d = readStore();
    if (d) {
      ST = d.state;
      SESS = d.sessions;
    }
    loaded = true;
    $("status").textContent = statusLine();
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
const liveSess = () => SESS.filter((s) => !s.archived);
function save() {
  writeStore(ST, SESS);
}

// ---------- Plan builder ----------
function unlockedIds() {
  return ORDER.slice(0, ST.unlocked);
}
/** Daily practice time in minutes (a per-person setting saved with the progress): 10-60, default 30. */
function practiceMinutes() {
  const m = Number(ST.dailyMinutes);
  return m >= 10 && m <= 60 ? Math.round(m / 5) * 5 : 30;
}
/** What to play in the one-hand bars, including the grace notes that hand plays for the other one. */
function oneHandCue(pat, hand) {
  const other = hand === "R" ? "L" : "R";
  const { graces, alternates } = handPart(pat, hand);
  if (!graces) return `Play just the ${hand} notes.`;
  const soft = graces === 1 ? "a soft, low grace note" : "two soft, low grace notes";
  if (alternates) return `High on each ${hand}, then ${soft} just before each ${other}.`;
  const kind = pat.fam === "Flam" ? "flam" : "drag";
  return `Play the ${hand} notes, plus ${soft} just before each ${other} ${kind}.`;
}
/** The hands-separately step's instructions. `plan` says how long each hand plays alone. */
function handsSeparatelyHow(pat, plan) {
  const right = handPart(pat, "R"),
    left = handPart(pat, "L"),
    graces = Math.max(right.graces, left.graces);
  if (!graces)
    return (
      plan +
      " If each hand is clean on its own, the whole rudiment comes together much faster. Big, accurate motions; get accents exactly in place before you think about speed."
    );
  const kind = pat.fam === "Flam" ? "flam" : "drag",
    notes = graces === 1 ? "grace note" : "grace notes",
    notYet = `One hand alone won't sound like a ${kind} yet.`;
  if (right.alternates)
    return (
      `Each hand alone goes ${graces === 1 ? "high, low, high, low" : "high, low-low, high, low-low"}: its own main note, then the soft ${notes} for the other hand's ${kind}. ` +
      `Stop the stick low after the main note; lift it after the ${notes}. ${notYet} ${plan}`
    );
  const [who, whose] =
    right.graces && left.graces
      ? ["Each hand", "the other hand's"]
      : left.graces
        ? ["The left hand", "the right hand's"]
        : ["The right hand", "the left hand's"];
  return `${who} plays its own notes plus the soft ${notes} for ${whose} ${kind}s. ${notYet} ${plan}`;
}
function makePlan() {
  const minutes = practiceMinutes();
  // Shorter sessions keep the focus rudiment and drop review blocks first.
  const reviews = minutes >= 25 ? 2 : minutes >= 18 ? 1 : 0;
  const ids = unlockedIds(),
    focus = ids[ids.length - 1],
    t = today();
  const need = (id) => {
    const r = ST.r[id];
    const gap = r.lastDate ? daysBetween(r.lastDate, t) : 30;
    return gap + (3 - (r.last || 2)) * 2;
  };
  const rev = ids
    .slice(0, -1)
    .map((id, i) => ({ id, s: need(id), i }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, 2)
    .map((x) => x.id);
  const B = (id) => ST.r[id].bpm,
    P = (id) => byId[id];
  const ssr = ST.r[1] ? ST.r[1].bpm : 60,
    dsr = ST.r[6] ? ST.r[6].bpm : 60;
  // Optional extra work for a weaker hand ("L" or "R"), a per-person setting saved with the progress.
  const weak = ST.weakHand === "L" || ST.weakHand === "R" ? ST.weakHand : null;
  const handName = (h) => (h === "L" ? "left" : "right");
  const first = weak === "R" ? "L" : "R";
  const second = first === "R" ? "L" : "R";
  const blocks = [];
  blocks.push({
    kind: "warm",
    title: "Warm-up",
    phases: [
      {
        name: "Eight on a hand",
        secs: weak ? 60 : 120,
        bpm: 70,
        pat: WARM.eight,
        how: "Full, relaxed strokes from about 9 inches. Let the stick bounce back up on its own: no squeezing, no forcing.",
      },
      ...(weak
        ? [
            {
              name: `${weak === "L" ? "Left" : "Right"} hand alone`,
              secs: 60,
              bpm: 70,
              pat: weak === "L" ? WARM.left : WARM.right,
              how: "Extra reps for your weaker hand. Same full, relaxed strokes as the other hand: match its height, sound and evenness. If it tightens up, slow your breathing and let the stick rebound.",
            },
          ]
        : []),
      {
        name: "Single strokes",
        secs: 60,
        bpm: clampB(ssr - 6),
        pat: P(1),
        how: "Even height and sound from both hands. Shoulders down, loose grip.",
      },
      {
        name: "Double strokes",
        secs: 60,
        bpm: clampB(dsr - 6),
        pat: P(6),
        how: "Make the second note of each double as strong as the first.",
      },
      {
        name: "Accent and tap",
        secs: 60,
        bpm: 60,
        pat: WARM.acc3,
        how: "Accents are down-strokes: start about 12 inches up and stop the stick low, right above the pad. Taps stay at about 2 inches. The tap just before an accent lifts the stick back up (an up-stroke).",
      },
    ],
  });
  const ladder = (b, steps) => steps.map((s) => clampB(b + s));
  const Pm = (id) => byId[id].mir;
  const f = focus,
    fb = B(f),
    fl = ladder(fb, [-8, -4, 0, 4]);
  const HANDS = {
    repeat: false,
    list: [
      {
        n: 16,
        lab: `${first === "R" ? "Right" : "Left"} hand only`,
        sub: oneHandCue(P(f), first) + " The click keeps your place.",
      },
      {
        n: weak ? 32 : 16,
        lab: `${second === "R" ? "Right" : "Left"} hand only`,
        sub: handPart(P(f), second).graces
          ? oneHandCue(P(f), second) + ` Aim for the same sound as the ${handName(first)}.`
          : `Now just the ${second} notes` +
            (weak ? ", for twice as long (it's your weaker hand)" : "") +
            `. Aim for the same sound as the ${handName(first)}.`,
      },
      {
        n: 0,
        lab: "Both hands",
        sub:
          P(f).fam === "Flam"
            ? "Now they're real flams: listen for one thick note, not two separate hits or a flat pop."
            : "Put it together and say the sticking out loud.",
      },
    ],
  };
  const DYN = {
    repeat: true,
    dyn: true,
    list: [
      {
        n: 16,
        lab: "Soft",
        short: "soft",
        lv: 0.25,
        sub: "Taps about 1 inch · accents about 4 inches",
      },
      {
        n: 16,
        lab: "Get louder ↗",
        short: "louder",
        from: 0.25,
        to: 1,
        sub: "Raise the sticks a little every beat",
      },
      {
        n: 16,
        lab: "Loud",
        short: "loud",
        lv: 1,
        sub: "Taps about 3 inches · accents about 12 inches",
      },
      {
        n: 16,
        lab: "Get softer ↘",
        short: "softer",
        from: 1,
        to: 0.25,
        sub: "Lower the sticks a little every beat",
      },
    ],
  };
  const isNew = ST.r[f].n === 0 && ST.unlocked > 3;
  blocks.push({
    kind: "rud",
    role: isNew ? "New rudiment" : "Focus rudiment",
    id: f,
    bpm: fb,
    top: fl[3],
    phases: [
      {
        name: "Slow and exact",
        secs: 120,
        bpm: clampB(fb - 12),
        pat: P(f),
        segs: HANDS,
        how:
          (isNew ? "New one! " : "") +
          handsSeparatelyHow(
            P(f),
            `4 bars ${handName(first)} hand alone, ${weak ? 8 : 4} bars ${handName(second)} hand alone` +
              (weak ? " (your weaker hand gets twice as long)" : "") +
              ", then both hands.",
          ),
      },
      ...fl.map((b, i) => ({
        name: "Tempo ladder",
        secs: 60,
        bpm: b,
        pat: P(f),
        steps: fl,
        step: i,
        how:
          i < 3
            ? "Same time at each tempo. Stay relaxed as it speeds up, and keep the sound even."
            : "Top of the ladder, a little past your working tempo. Keep it controlled. If it falls apart, ease off rather than tensing up.",
      })),
      {
        name: "Dynamics",
        secs: 90,
        bpm: clampB(fb - 4),
        pat: P(f),
        segs: DYN,
        how:
          "Follow the volume guide: 4 bars soft, 4 bars getting louder, 4 bars loud, 4 bars getting softer, then again. Change volume with stick height, not by squeezing" +
          (P(f).hasAcc ? ", and keep accents louder than taps at every level" : "") +
          ". With pattern playback on, it follows the volume too.",
      },
      {
        name: "Lead with your left hand",
        secs: 90,
        bpm: clampB(fb - 4),
        pat: Pm(f),
        how:
          "Same rudiment, mirrored: every R is now L and every L is now R, and the music shows it." +
          (weak === "L" ? " Your weaker hand gets the lead." : ""),
      },
    ],
  });
  const r1 = rev[0],
    b1 = B(r1),
    l1 = ladder(b1, [-4, 0, 4]);
  if (reviews >= 1)
    blocks.push({
      kind: "rud",
      role: "Review",
      id: r1,
      bpm: b1,
      top: l1[2],
      phases: [
        ...l1.map((b, i) => ({
          name: "Tempo ladder",
          secs: 60,
          bpm: b,
          pat: P(r1),
          steps: l1,
          step: i,
          how: "Same time at each tempo. Listen for evenness between your hands.",
        })),
        {
          name: "Gap click",
          secs: 120,
          bpm: b1,
          pat: P(r1),
          gap: true,
          how: "The click (and pattern playback, if on) plays 4 beats, then goes silent for 4. Keep playing through the gap. If you're still lined up when it comes back, your inner time is solid.",
        },
        {
          name: "Left lead, flat and even",
          secs: 60,
          bpm: clampB(b1 - 4),
          pat: Pm(r1),
          how:
            (P(r1).hasAcc ? "Ignore the accents. " : "") +
            "Lead with your left hand (the music is mirrored). Every note at the same low height, about 2 inches, perfectly even. Listen for the left matching the right.",
        },
      ],
    });
  const r2 = rev[1],
    b2 = B(r2),
    mixB = clampB(Math.min(b2, fb) - 4);
  if (reviews >= 2)
    blocks.push({
      kind: "rud",
      role: "Review",
      id: r2,
      bpm: b2,
      top: clampB(b2 + 4),
      phases: [
        {
          name: "Open – closed – open",
          secs: 180,
          bpm: clampB(b2 - 12),
          sweep: [clampB(b2 - 12), clampB(b2 + 4)],
          pat: P(r2),
          how: "The tempo glides slowly up to fast (closed) and back down to slow (open). Stay with the click the whole way.",
        },
        {
          name: "Big accents, small taps",
          secs: 120,
          bpm: clampB(b2 - 4),
          pat: P(r2).hasAcc ? P(r2) : P(r2).accv,
          how:
            (P(r2).hasAcc
              ? ""
              : "This rudiment has no accents of its own, so this step adds them on " +
                P(r2).accv.desc +
                " (the > marks in the music). ") +
            "Make the difference between accents and taps really obvious: accents from 12 inches, taps from 2.",
        },
        {
          name: "Mix it up",
          secs: 60,
          bpm: mixB,
          pat: P(r2),
          segs: {
            repeat: true,
            list: [
              { n: 16, lab: P(r2).name, sub: "Switch every 4 bars", pat: P(r2) },
              { n: 16, lab: P(f).name, sub: "Switch every 4 bars", pat: P(f) },
            ],
          },
          how: "Swap between two rudiments every 4 bars without stopping; the music changes when it's time. Mixing rudiments feels harder in the moment, but it helps them stick from day to day.",
        },
      ],
    });
  blocks.push({
    kind: "cool",
    title: "Cool-down",
    phases: [
      {
        name: "Slow legato strokes",
        secs: 90,
        bpm: 60,
        pat: WARM.legato,
        how: "Big, slow, relaxed strokes. Breathe out and let your forearms go loose.",
      },
      {
        name: "Soft quarter notes",
        secs: 60,
        bpm: 60,
        pat: WARM.quarters,
        how: "Barely above the pad. Aim for every note to sound exactly the same.",
      },
      {
        name: "Stretch",
        secs: 90,
        bpm: 0,
        pat: null,
        how: [
          "Arm straight out, palm up. Gently pull your fingers back for 20 seconds.",
          "Turn the palm down. Pull your fingers toward you for 20 seconds.",
          "Do the same with the other arm.",
          "Shake your hands out. No click for this one.",
        ],
      },
    ],
  });
  fitToTime(blocks, minutes);
  blocks.forEach((b) => {
    b.secs = b.phases.reduce((a, p) => a + p.secs, 0);
    if (b.kind === "rud") b.title = P(b.id).name;
  });
  return blocks;
}

/**
 * Scales every step so the plan fills the chosen practice time, in 15-second units.
 * A hands-separately step always keeps room for its separate-hand bars plus some time
 * with both hands, and no step drops under 30 seconds.
 */
function fitToTime(blocks, minutes) {
  const base = blocks.reduce((a, b) => a + b.phases.reduce((x, p) => x + p.secs, 0), 0);
  const k = (minutes * 60) / base;
  for (const b of blocks) {
    for (const p of b.phases) {
      let secs = Math.round((p.secs * k) / 15) * 15;
      if (p.segs && !p.segs.repeat && p.bpm) {
        const beats = p.segs.list.reduce((a, q) => a + q.n, 0);
        secs = Math.max(secs, Math.ceil(((beats * 60) / p.bpm + 30) / 15) * 15);
      }
      p.secs = Math.max(30, secs);
    }
  }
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

function pulseLoop() {
  requestAnimationFrame(pulseLoop);
  const p = $("pulse");
  if (!A.on || !A.ctx) {
    p.className = "";
    return;
  }
  const b = bAt(A.ctx.currentTime),
    rel = b - A.ci,
    fr = b - Math.floor(b);
  if (rel < 0) p.className = b >= 0 && fr < 0.25 ? "one" : "";
  else
    p.className =
      fr < 0.18 && A.click && !gapOff(rel) ? (Math.floor(rel + 1e-6) % 4 === 0 ? "one" : "on") : "";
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
  ctxOn();
  A.sub = +$("oSub").value;
  A.play = $("oPat").checked && !micActive();
  S = {
    plan: makePlan(),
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
    });
    if (saved.rate) {
      S.running = false;
      showRate();
      return;
    }
    enterPhase();
    S.left = saved.left;
    S.adj = saved.adj || 0;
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
        date: today(),
        bi: S.bi,
        pi: S.pi,
        left: S.left,
        adj: S.adj,
        pb: S.pb || 0,
        ratings: S.ratings,
        elapsed: S.elapsed,
        rate: !$("rate").hidden,
        mins: practiceMinutes(),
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
function savedRun() {
  try {
    const r = JSON.parse(localStorage.getItem(RUN_KEY) || "null");
    // A resume only fits the plan it was saved with.
    return r && r.date === today() && (r.mins || 30) === practiceMinutes() ? r : null;
  } catch {
    return null;
  }
}
function pausedText(p) {
  if (S.left >= p.secs - 0.05)
    return p.bpm ? "Ready? Tap Play for a 4-beat count-in." : "Ready? Tap Play to start the timer.";
  return p.bpm ? "Paused. Tap Play for a 4-beat count-in." : "Paused. Tap Play when you're ready.";
}
function setPaused(p) {
  if (!S) return;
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
    $("rPaused").textContent = pausedText(c);
  } else {
    S.endAt = null;
    micEnsure();
    micStepStart();
    if (c.bpm) {
      const b = phaseBpm(c, c.secs - S.left),
        off = Math.floor((S.pb || 0) / 4) * 4;
      S.pb = off;
      mStart(b, c.pat, 4, c.segs, off);
      S.ciUntil = performance.now() + (4 * 60000) / b + 150;
    }
    lockScreen();
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden && S && S.running) setPaused(true);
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
        ? '<span class="cur">4 on · 4 silent</span>'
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
        const pl = A.pat && A.pat.beats,
          unit =
            pl && Math.abs(pl - Math.round(pl)) < 1e-6 && pl > 0
              ? 4 % Math.round(pl) === 0
                ? 4
                : Math.round(pl)
              : 4;
        S.endAt = Math.ceil((rel - 0.05) / unit) * unit;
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
  const blk = S.plan[S.bi];
  $("run").hidden = true;
  $("rate").hidden = false;
  pick = 0;
  $("rateBlk").textContent = blk.role + " · tempo " + blk.bpm + " BPM";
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
// top (fastest clean BPM) is kept for compatibility: a clean rating logs the block's working tempo
$("rateGo").onclick = () => {
  const blk = S.plan[S.bi],
    note = $("noteIn").value.trim().slice(0, 500),
    it = { id: blk.id, bpm: blk.bpm, rating: pick, top: pick === 3 ? blk.bpm : 0 };
  if (note) it.note = note;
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
$("bm").onclick = () => {
  if (!S) return;
  S.adj -= 2;
  if (A.on) mBpm(phaseBpm(cur(), cur().secs - S.left));
  showBpm();
};
$("bp").onclick = () => {
  if (!S) return;
  S.adj += 2;
  if (A.on) mBpm(phaseBpm(cur(), cur().secs - S.left));
  showBpm();
};
$("oPat").onchange = (e) => (A.play = e.target.checked && !micActive());
$("oSub").onchange = (e) => {
  A.sub = +e.target.value;
  if (A.on) A.next = Math.ceil(A.sched);
};

async function finish(complete) {
  clearInterval(S.iv);
  mStop();
  clearRun();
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
  const t = today();
  if (!items.length) {
    $("doneTitle").textContent = "Session ended";
    $("doneMsg").textContent = "Nothing was rated, so nothing changes for tomorrow.";
    $("doneRes").innerHTML = "";
    $("saveMsg").textContent = "";
    S = null;
    micDraw();
    return;
  }
  const focusBefore = ORDER[ST.unlocked - 1];
  let unlocked = null;
  // 3 = +4 BPM; 2 = same, or +2 if the last rating was also 2; 1 = -4 (floor 40)
  items.forEach((it) => {
    const r = ST.r[it.id],
      prev = r.last;
    r.n++;
    r.last = it.rating;
    r.lastDate = t;
    if (it.rating === 3) {
      r.clean++;
      r.bpm = clampB(r.bpm + 4);
    } else if (it.rating === 2) {
      if (prev === 2) r.bpm = clampB(r.bpm + 2);
    } else r.bpm = clampB(Math.max(40, r.bpm - 4));
    r.best = Math.max(r.best || 0, it.top || 0);
  });
  const fr = ST.r[focusBefore];
  if (ST.unlocked < ORDER.length && (fr.clean >= 2 || (fr.n >= 5 && fr.last >= 2))) {
    unlocked = ORDER[ST.unlocked];
    ST.unlocked++;
    ST.r[unlocked] = ST.r[unlocked] || newR(unlocked);
  }
  ST.sessions++;
  ST.minutes += mins;
  if (!ST.days.includes(t)) ST.days.push(t);
  const sess = { date: t, ts: Date.now(), mins, complete, items, unlocked };
  SESS.push(sess);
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
  } catch {
    $("saveMsg").textContent =
      "Couldn't save yet. Your results are kept on this page until you leave.";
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
  clearRun();
  startSession();
};

// ---------- Render: today ----------
function renderToday() {
  const t = today(),
    done = ST.days.includes(t);
  const dayN = ST.days.length + (done ? 0 : 1);
  const plan = makePlan();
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
  const sr = !S && loaded && savedRun();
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
    (done ? "Tomorrow · Day " + (dayN + 1) : "Day " + dayN) + ` · ${practiceMinutes()} minutes`;
  const f = ORDER[ST.unlocked - 1];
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
        `<div class="blk ${b.kind === "rud" ? "r" : ""}"><div class="num">${Math.round(b.secs / 60)} min${b.kind === "rud" ? " · " + esc(b.role) : ""}</div><h3>${esc(b.title)}</h3>${b.kind === "rud" ? `<div class="stk">${esc(byId[b.id].stick)}</div><div class="small"><b>${b.bpm} BPM</b> working tempo</div>` : ""}<ul>${b.phases
          .filter((p) => !p.steps || p.step === 0)
          .map(
            (p) =>
              `<li>${esc(p.name)}${p.steps ? " " + p.steps.join(" → ") : p.sweep ? " " + p.sweep[0] + " ↔ " + p.sweep[1] : ""}</li>`,
          )
          .join("")}</ul></div>`,
    )
    .join("");
  $("startBtn").disabled = !loaded;
  $("startBtn").textContent = done ? "Practice again" : "Start session";
  $("sub").textContent = fmtDate(t);
}

// ---------- Render: progress ----------
function renderOptions() {
  $("weakSel").value = ST.weakHand || "";
  $("minSel").value = practiceMinutes();
  $("minVal").textContent = practiceMinutes() + " min";
}
function renderProgress() {
  const ids = unlockedIds(),
    t = today();
  let streak = 0;
  {
    let d = pdate(t);
    if (!ST.days.includes(t)) d.setDate(d.getDate() - 1);
    while (ST.days.includes(dstr(d))) {
      streak++;
      d.setDate(d.getDate() - 1);
    }
  }
  const clean = ids.filter((id) => ST.r[id].clean > 0).length;
  $("stats").innerHTML = [
    [ST.sessions, "sessions"],
    [streak, "day streak"],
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
  sel.value = prev && ids.includes(+prev) ? prev : String(ORDER[ST.unlocked - 1]);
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
  const pos = {};
  ORDER.forEach((id, i) => (pos[id] = i));
  $("lib").innerHTML = Object.keys(FAM)
    .map(
      (f) =>
        `<h3 class="fam">${FAM[f]}</h3><div class="rlist">${RUD.filter((r) => r[2] === f)
          .map((r) => {
            const id = r[0],
              st = ST.r[id],
              un = pos[id] < ST.unlocked,
              isF = id === ORDER[ST.unlocked - 1];
            const chip = isF
              ? '<span class="chip f">Focus</span>'
              : un
                ? `<span class="chip a">${st.bpm} BPM</span>`
                : `<span class="chip">Unlocks ${ordinal(pos[id] - ST.unlocked + 1)} in line</span>`;
            return `<details class="ru" data-id="${id}"><summary><span class="num">${id}</span><span><b>${esc(byId[id].name)}</b><br><span class="stk">${esc(byId[id].stick)}</span></span>${chip}</summary><div class="rbody"><div class="notation"></div><p class="small" style="margin:0">${esc(TIP_ID[id] || TIP[f])}</p><div class="go"><button class="hear">Hear it at ${un ? st.bpm : byId[id].start} BPM</button>${un && st.best ? `<span class="mute small">Fastest clean: ${st.best} BPM · ${st.n} sessions</span>` : ""}</div></div></details>`;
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
const RLAB = ["", "Sloppy", "Okay", "Clean"];
function exportCsv() {
  const q = (v) => {
    v = v == null ? "" : String(v);
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  const rows = [
    [
      "date",
      "session_minutes",
      "completed",
      "rudiment_number",
      "rudiment",
      "working_bpm",
      "rating",
      "rating_label",
      "fastest_clean_bpm",
      "unlocked_after_session",
      "notes",
      "mic_avg_ms",
      "mic_spread_ms",
      "mic_right_avg_ms",
      "mic_left_avg_ms",
      "mic_heard_pct",
    ],
  ];
  liveSess().forEach((x) =>
    (x.items || []).forEach((i) =>
      rows.push([
        x.date,
        x.mins,
        x.complete ? "yes" : "no",
        i.id,
        byId[i.id] ? byId[i.id].name : "",
        i.bpm,
        i.rating,
        RLAB[i.rating] || "",
        i.top || "",
        x.unlocked ? byId[x.unlocked].name : "",
        i.note || "",
        i.mic ? i.mic.avg : "",
        i.mic ? i.mic.sd : "",
        i.mic && i.mic.r ? i.mic.r.avg : "",
        i.mic && i.mic.l ? i.mic.l.avg : "",
        i.mic ? i.mic.heard : "",
      ]),
    ),
  );
  return rows.map((r) => r.map(q).join(",")).join("\r\n") + "\r\n";
}
function exportJson() {
  const startDate = [...ST.days].sort()[0] || null;
  return backupJson({ state: ST, sessions: SESS, startDate, order: ORDER });
}
function exportText() {
  const ids = unlockedIds(),
    L = [];
  L.push(`Rudiment Coach data, exported ${today()}`);
  L.push(
    `Sessions: ${ST.sessions} · Minutes: ${ST.minutes} · Daily practice time: ${practiceMinutes()} min · Days practiced: ${ST.days.length} · Unlocked: ${ST.unlocked}/40 · Current focus: ${byId[ORDER[ST.unlocked - 1]].name}`,
  );
  L.push("");
  L.push(
    "Rudiments (working BPM / fastest clean BPM / sessions / clean ratings / last rating / last practiced):",
  );
  ids.forEach((id) => {
    const r = ST.r[id];
    L.push(
      `- #${id} ${byId[id].name}: ${r.bpm} / ${r.best || "-"} / ${r.n} / ${r.clean} / ${RLAB[r.last] || "-"} / ${r.lastDate || "never"}`,
    );
  });
  L.push("");
  L.push("Session log:");
  const LS2 = liveSess();
  if (!LS2.length) L.push("(no sessions yet)");
  LS2.forEach((x) =>
    L.push(
      `${x.date} (${x.mins} min${x.complete ? "" : ", ended early"}): ` +
        (x.items || [])
          .map(
            (i) =>
              `${byId[i.id].name} ${i.bpm} BPM ${RLAB[i.rating]}${i.note ? " (notes: " + i.note + ")" : ""}${i.mic ? " [" + summaryShort(i.mic) + "]" : ""}`,
          )
          .join("; ") +
        (x.unlocked ? ` · unlocked ${byId[x.unlocked].name}` : ""),
    ),
  );
  if (SESS.length > LS2.length)
    L.push(
      `(${SESS.length - LS2.length} archived session(s) are left out above but kept in the raw data.)`,
    );
  L.push("");
  L.push(
    "Rules: clean (3) = +4 BPM next time, okay (2) = same (+2 if the previous rating was also okay), sloppy (1) = -4 BPM. Next rudiment unlocks after 2 clean ratings on the focus, or 5 sessions ending on okay or better.",
  );
  L.push("");
  L.push(
    "Mic timing (when on): avg = average offset from the click in ms (+ late, - early), spread = standard deviation, R / L = each hand's average.",
  );
  L.push("");
  L.push("Raw data (JSON):");
  L.push(JSON.stringify({ state: ST, sessions: SESS }));
  return L.join("\n");
}
/** Saves a file: the share sheet on iPhone (Save to Files), a normal download elsewhere. */
async function doDownload(name, data, type) {
  const msg = $("dataMsg");
  const blob = new Blob([data], { type });
  const file = new File([blob], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      msg.textContent = "Done. Keep the file somewhere safe, like iCloud Drive.";
      return;
    } catch (e) {
      if (e && e.name === "AbortError") {
        msg.textContent = "Cancelled.";
        return;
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
}
$("dlCsv").onclick = () =>
  doDownload(`rudiment-coach-sessions-${today()}.csv`, exportCsv(), "text/csv");
$("dlJson").onclick = () =>
  doDownload(`rudiment-coach-backup-${today()}.json`, exportJson(), "application/json");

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
    ST = pending.state;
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
  loaded = true;
  $("status").textContent = statusLine();
  renderAll();
};
$("copyData").onclick = async () => {
  const t = exportText(),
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
pulseLoop();
load();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {
    // offline use just won't be available
  });
}
