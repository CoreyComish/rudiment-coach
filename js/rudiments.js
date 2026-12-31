/**
 * The 40 PAS International Drum Rudiments, the learning order, and the pattern
 * parser that turns a compact token string into ABC notation (for abcjs) and
 * timed note events (for the metronome and the mic timing).
 */

// ---------- Data: the 40 PAS rudiments ----------
// tokens: R/L notes; > accent; f flam; d drag; z buzz; trailing number = length in grid units; -N rest; (3 / (6 / (p:q:r tuplets; _ beam break; | bar line
// [PAS number, name, family, grid (16 = 16th-note units, 32 = 32nd), starting BPM, pattern]
const RUD = [
  [1, "Single stroke roll", "Roll", 16, 60, "R L R L _ R L R L"],
  [2, "Single stroke four", "Roll", 16, 60, "(3 R L R >L2 _ (3 R L R >L2"],
  [3, "Single stroke seven", "Roll", 16, 55, "(6 R L R L R L _ >R4 | (6 L R L R L R _ >L4"],
  [4, "Multiple bounce roll", "Roll", 16, 60, "zR2 zL2 _ zR2 zL2"],
  [5, "Triple stroke roll", "Roll", 16, 50, "(6 R R R L L L _ (6 R R R L L L"],
  [6, "Double stroke open roll", "Roll", 16, 60, "R R L L _ R R L L"],
  [7, "Five stroke roll", "Roll", 32, 50, "R R L L >R4 _ L L R R >L4"],
  [8, "Six stroke roll", "Roll", 32, 50, ">R2 L L R R >L2 _ >R2 L L R R >L2"],
  [9, "Seven stroke roll", "Roll", 32, 50, "(6 R R L L R R _ >L4 _ (6 R R L L R R _ >L4"],
  [10, "Nine stroke roll", "Roll", 32, 50, "R R L L R R L L _ >R8 | L L R R L L R R _ >L8"],
  [
    11,
    "Ten stroke roll",
    "Roll",
    32,
    50,
    "R R L L R R L L _ >R2 >L2 -4 | R R L L R R L L _ >R2 >L2 -4",
  ],
  [
    12,
    "Eleven stroke roll",
    "Roll",
    32,
    50,
    "R R L L R R L L _ R R >L2 -4 | R R L L R R L L _ R R >L2 -4",
  ],
  [
    13,
    "Thirteen stroke roll",
    "Roll",
    32,
    50,
    "R R L L R R L L _ R R L L >R4 | L L R R L L R R _ L L R R >L4",
  ],
  [
    14,
    "Fifteen stroke roll",
    "Roll",
    32,
    50,
    "R R L L R R L L _ R R L L R R >L2 | R R L L R R L L _ R R L L R R >L2",
  ],
  [
    15,
    "Seventeen stroke roll",
    "Roll",
    32,
    50,
    "R R L L R R L L _ R R L L R R L L _ >R4 -4 | L L R R L L R R _ L L R R L L R R _ >L4 -4",
  ],
  [16, "Single paradiddle", "Diddle", 16, 60, ">R L R R _ >L R L L"],
  [17, "Double paradiddle", "Diddle", 16, 50, "(6 >R L R L R R _ (6 >L R L R L L"],
  [18, "Triple paradiddle", "Diddle", 16, 55, ">R L R L _ R L R R _ >L R L R _ L R L L"],
  [19, "Single paradiddle-diddle", "Diddle", 16, 50, "(6 >R L R R L L _ (6 >R L R R L L"],
  [20, "Flam", "Flam", 16, 70, "fR2 fL2 _ fR2 fL2"],
  [21, "Flam accent", "Flam", 16, 60, "(3 >fR2 L2 R2 _ (3 >fL2 R2 L2"],
  [22, "Flam tap", "Flam", 16, 55, ">fR R >fL L _ >fR R >fL L"],
  [23, "Flamacue", "Flam", 16, 55, "fR >L R L _ fR4 | fL >R L R _ fL4"],
  [24, "Flam paradiddle", "Flam", 16, 55, ">fR L R R _ >fL R L L"],
  [25, "Single flammed mill", "Flam", 16, 55, ">fR R L R _ >fL L R L"],
  [26, "Flam paradiddle-diddle", "Flam", 16, 50, "(6 >fR L R R L L _ (6 >fL R L L R R"],
  [27, "Pataflafla", "Flam", 16, 50, ">fR L R >fL _ >fR L R >fL"],
  [28, "Swiss Army triplet", "Flam", 16, 60, "(3 >fR2 R2 L2 _ (3 >fR2 R2 L2"],
  [29, "Inverted flam tap", "Flam", 16, 50, ">fR L >fL R _ >fR L >fL R"],
  [30, "Flam drag", "Flam", 16, 55, "(3:2:4 >fR2 L L R2 _ (3:2:4 >fL2 R R L2"],
  [31, "Drag", "Drag", 16, 70, "dR2 dL2 _ dR2 dL2"],
  [32, "Single drag tap", "Drag", 16, 60, "dR2 >L2 _ dL2 >R2"],
  [33, "Double drag tap", "Drag", 16, 55, "dR2 dR2 >L2 _ dL2 dL2 >R2"],
  [34, "Lesson 25", "Drag", 16, 60, "dR L >R2 _ dR L >R2"],
  [35, "Single dragadiddle", "Drag", 32, 50, ">R R L2 R2 R2 _ >L L R2 L2 L2"],
  [36, "Drag paradiddle #1", "Drag", 16, 55, ">R2 dR L R R _ >L2 dL R L L"],
  [37, "Drag paradiddle #2", "Drag", 16, 55, ">R2 dR2 _ dR L R R | >L2 dL2 _ dL R L L"],
  [38, "Single ratamacue", "Drag", 16, 55, "(3 dR L R _ >L2 | (3 dL R L _ >R2"],
  [39, "Double ratamacue", "Drag", 16, 55, "dR2 _ (3 dR L R _ >L2 | dL2 _ (3 dL R L _ >R2"],
  [40, "Triple ratamacue", "Drag", 16, 50, "dR2 dR2 _ (3 dR L R _ >L2 | dL2 dL2 _ (3 dL R L _ >R2"],
];
const FAM = {
  Roll: "Roll rudiments",
  Diddle: "Diddle rudiments",
  Flam: "Flam rudiments",
  Drag: "Drag rudiments",
};
const TIP = {
  Roll: "Match stick heights hand to hand and let the pad throw the stick back up. On doubles, the second stroke should be as loud as the first: use your fingers on the rebound.",
  Diddle:
    "Accents high, everything else low. Keep the doubles even, so they don't sound like a flam.",
  Flam: "Grace note from about 1 inch, main note from high up. The sticks land close together but never at the same moment, and the hands swap jobs each flam.",
  Drag: "The two grace notes are a soft, tight double from the low hand, tucked right in front of the main note. Never let them get louder than the main note.",
};
const TIP_ID = {
  4: "Press slightly into the pad so each stroke buzzes for its whole note value. Aim for one smooth, unbroken sound.",
  5: "Three even strokes per hand. The third tends to get weak, so listen for it.",
  1: "Same height, same sound from both hands. Relax your shoulders and grip.",
  6: "Make it sound like single strokes: RR and LL at the same volume.",
  16: "Accent from about 12 inches, then drop the stick low straight away (a down-stroke) so the taps stay quiet.",
};
// Learning order: known basics first, then flam and drag (the usual first five), then a gradual difficulty ramp
const ORDER = [
  1, 6, 16, 20, 31, 2, 21, 22, 32, 7, 3, 4, 17, 19, 9, 34, 5, 24, 38, 23, 8, 33, 10, 29, 25, 36, 11,
  18, 35, 27, 12, 26, 30, 39, 13, 28, 37, 14, 40, 15,
];
const byId = {};
RUD.forEach(
  (r) => (byId[r[0]] = { id: r[0], name: r[1], fam: r[2], u: r[3], start: r[4], src: r[5] }),
);

// ---------- Pattern parser -> notation + audio events ----------
function parse(src, u) {
  const upb = u / 4;
  let t = 0,
    tup = null,
    abc = "",
    ev = [],
    stick = [];
  for (const tok of src.trim().split(/\s+/)) {
    if (tok === "_") {
      abc += " ";
      continue;
    }
    if (tok === "|") {
      abc += " | ";
      stick.push(" ");
      continue;
    }
    if (tok[0] === "(") {
      const a = tok.slice(1).split(":").map(Number);
      const p = a[0],
        q = a[1] || (p === 3 ? 2 : 4),
        r = a[2] || p;
      tup = { f: q / p, left: r };
      abc += `(${p}:${q}:${r}`;
      continue;
    }
    let d,
      acc = false,
      g = 0,
      z = false,
      h = null;
    if (tok[0] === "-") {
      d = +tok.slice(1) || 1;
      abc += "z" + (d > 1 ? d : "");
    } else {
      const m = tok.match(/^([>fdz]*)([RL])(\d*)$/);
      if (!m) throw new Error("bad token " + tok);
      acc = m[1].includes(">");
      g = m[1].includes("f") ? 1 : m[1].includes("d") ? 2 : 0;
      z = m[1].includes("z");
      h = m[2];
      d = +m[3] || 1;
      const o = h === "R" ? "l" : "r",
        lab = (g ? o.repeat(g) : "") + h;
      stick.push(lab);
      abc +=
        (g === 1 ? "{/B}" : g === 2 ? "{BB}" : "") +
        `"_${h}"` +
        (acc ? "!>!" : "") +
        (z ? "!///!" : "") +
        "B" +
        (d > 1 ? d : "");
    }
    const dur = d * (tup ? tup.f : 1);
    if (h) ev.push({ b: t / upb, len: dur / upb, h, acc, g, z });
    t += dur;
    if (tup && --tup.left <= 0) tup = null;
  }
  return {
    ev,
    beats: Math.round((t / upb) * 1e6) / 1e6, // tuplets add up with float error
    abc: `X:1\nL:1/${u}\nM:none\nK:C clef=perc stafflines=1 stem=up\n|:${abc}:|`,
    stick: stick.join(" ").replace(/ {3}/g, "  ·  "),
  };
}
const swapRL = (s) => s.replace(/[RL]/g, (c) => (c === "R" ? "L" : "R"));
// o.mir = the same rudiment led with the other hand (every R and L swapped), so the music matches what's played
RUD.forEach((r) => {
  const o = byId[r[0]];
  Object.assign(o, parse(o.src, o.u));
  o.mir = { name: o.name, ...parse(swapRL(o.src), o.u) };
});
// Rudiments with no accents of their own get an accented practice version for accent steps, written into the music:
// the first note of each double/triple when the pattern is built from same-size runs, otherwise every 4th note.
function accVariant(o) {
  const toks = o.src.trim().split(/\s+/),
    notes = [];
  toks.forEach((t, i) => {
    const m = t.match(/^([>fdz]*)([RL])(\d*)$/);
    if (m) notes.push({ i, h: m[2] });
  });
  const runs = [];
  notes.forEach((n, j) => {
    if (j && n.h === notes[j - 1].h) runs[runs.length - 1]++;
    else runs.push(1);
  });
  const k = runs.length && runs.every((x) => x === runs[0]) && runs[0] > 1 ? runs[0] : 0;
  notes.forEach((n, j) => {
    const on = k ? j === 0 || n.h !== notes[j - 1].h : j % 4 === 0;
    if (on && !toks[n.i].includes(">")) toks[n.i] = ">" + toks[n.i];
  });
  return {
    name: o.name,
    desc: k
      ? "the first note of each " + (k === 2 ? "double" : k === 3 ? "triple" : "group")
      : "every 4th note",
    ...parse(toks.join(" "), o.u),
  };
}
RUD.forEach((r) => {
  const o = byId[r[0]];
  o.hasAcc = o.src.includes(">");
  if (!o.hasAcc) o.accv = accVariant(o);
});
/**
 * What one hand plays when a pattern is practiced hands separately. Grace notes are written on
 * the main note they lead into, but the opposite hand plays them.
 * @returns {{graces:number, alternates:boolean}} graces: grace notes this hand plays before each of
 * the other hand's flams or drags (0 = none); alternates: its part is strictly main note, grace
 * note(s), main note, grace note(s), as in the plain flam and drag
 */
function handPart(o, hand) {
  const graces = Math.max(0, ...o.ev.filter((e) => e.h !== hand).map((e) => e.g));
  const alternates =
    graces > 0 && o.ev.every((e, i) => e.g && e.h !== o.ev[(i + 1) % o.ev.length].h);
  return { graces, alternates };
}
/** Syllables by position in the beat, in twelfths: 16ths, triplets and sextuplets. */
const SIXTEENTHS = { 3: "e", 6: "&", 9: "a" };
const TRIPLETS = { 4: "trip", 8: "let" };
const SEXTUPLETS = { 2: "trip", 4: "let", 6: "&", 8: "trip", 10: "let" };
/**
 * How to count a pattern out loud, up to four beats: "1 e & a 2 e & a". Notes between the
 * syllables (the second stroke of a fast double) are played but not counted.
 */
function countOf(pat) {
  const beats = [];
  for (const e of pat.ev) {
    const beat = Math.floor(e.b + 1e-6);
    if (beat < 4) (beats[beat] ||= []).push(Math.round((e.b - beat) * 1200) / 100);
  }
  return beats
    .map((notes, i) => {
      const names = notes.some((n) => n === 2 || n === 10)
        ? SEXTUPLETS
        : notes.some((n) => n === 4 || n === 8)
          ? TRIPLETS
          : SIXTEENTHS;
      return notes.map((n) => (n === 0 ? i + 1 : names[n])).filter(Boolean);
    })
    .flat()
    .join(" ");
}
const WARM = {
  eight: {
    name: "Eight on a hand",
    ...parse("R2 R2 _ R2 R2 _ R2 R2 _ R2 R2 | L2 L2 _ L2 L2 _ L2 L2 _ L2 L2", 16),
  },
  left: { name: "Left hand alone", ...parse("L2 L2 _ L2 L2 _ L2 L2 _ L2 L2", 16) },
  right: { name: "Right hand alone", ...parse("R2 R2 _ R2 R2 _ R2 R2 _ R2 R2", 16) },
  acc3: { name: "Accented triplets", ...parse("(6 >R L R >L R L _ (6 >R L R >L R L", 16) },
  legato: { name: "Slow legato strokes", ...parse("R2 L2 _ R2 L2", 16) },
  quarters: { name: "Soft quarter notes", ...parse("R4 L4 R4 L4", 16) },
};

/** Beats per bar for the click: 4, or 3 for the patterns that only fit bars of three. */
const barBeats = (pat) => (pat && pat.beats % 3 === 0 ? 3 : 4);

/** Beats until both the bar and the pattern start over. */
const cycleBeats = (pat) => Math.max(barBeats(pat), pat ? pat.beats : 0);

export {
  RUD,
  FAM,
  TIP,
  TIP_ID,
  ORDER,
  byId,
  parse,
  swapRL,
  handPart,
  barBeats,
  cycleBeats,
  countOf,
  WARM,
};
