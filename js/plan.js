/**
 * The daily plan: turns the saved progress into a session of blocks and timed steps.
 * No DOM or storage here, so it can be unit tested in Node.
 */

import { byId, handPart, barBeats, WARM } from "./rudiments.js";
import { unlockedIds, practiceMinutes } from "./progress.js";
import { clampB, daysBetween } from "./util.js";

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
/**
 * Builds the session for a date from the saved progress.
 * @param {object} ST saved state; @param {string} date YYYY-MM-DD
 */
export function makePlan(ST, date) {
  const minutes = practiceMinutes(ST);
  // Shorter sessions keep the focus rudiment and drop review blocks first.
  const ids = unlockedIds(ST),
    focus = ids[ids.length - 1];
  const reviews = Math.min(ids.length - 1, minutes >= 25 ? 2 : minutes >= 18 ? 1 : 0);
  const need = (id) => {
    const r = ST.r[id];
    const gap = r.lastDate ? daysBetween(r.lastDate, date) : 30;
    return gap + (3 - (r.last || 2)) * 2;
  };
  const rev = ids
    .slice(0, -1)
    .map((id, i) => ({ id, s: need(id), i }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, 2)
    .map((x) => x.id);
  const B = (id) => ST.r[id]?.bpm, // undefined when there is no review rudiment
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
  // Cues last whole bars of the focus rudiment.
  const bar = barBeats(P(f));
  const HANDS = {
    repeat: false,
    list: [
      {
        n: 4 * bar,
        hand: first,
        lab: `${first === "R" ? "Right" : "Left"} hand only`,
        sub: oneHandCue(P(f), first) + " The click keeps your place.",
      },
      {
        n: (weak ? 8 : 4) * bar,
        hand: second,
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
        n: 4 * bar,
        lab: "Soft",
        short: "soft",
        lv: 0.25,
        sub: "Taps about 1 inch · accents about 4 inches",
      },
      {
        n: 4 * bar,
        lab: "Get louder ↗",
        short: "louder",
        from: 0.25,
        to: 1,
        sub: "Raise the sticks a little every beat",
      },
      {
        n: 4 * bar,
        lab: "Loud",
        short: "loud",
        lv: 1,
        sub: "Taps about 3 inches · accents about 12 inches",
      },
      {
        n: 4 * bar,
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
          how: `The click (and pattern playback, if on) plays ${barBeats(P(r1))} beats, then goes silent for ${barBeats(P(r1))}. Keep playing through the gap. If you're still lined up when it comes back, your inner time is solid.`,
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
              { n: 4 * barBeats(P(r2)), lab: P(r2).name, sub: "Switch every 4 bars", pat: P(r2) },
              { n: 4 * bar, lab: P(f).name, sub: "Switch every 4 bars", pat: P(f) },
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
