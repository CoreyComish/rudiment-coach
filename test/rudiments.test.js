import { test } from "node:test";
import assert from "node:assert/strict";
import { RUD, ORDER, byId, parse, handPart, countOf } from "../js/rudiments.js";

test("all 40 rudiments are defined and in the learning order once", () => {
  assert.equal(RUD.length, 40);
  assert.deepEqual(
    [...ORDER].sort((a, b) => a - b),
    Array.from({ length: 40 }, (_, i) => i + 1),
  );
});

test("every pattern parses to whole beats with notes inside the pattern", () => {
  for (const r of RUD) {
    const o = byId[r[0]];
    assert.ok(o.ev.length > 0, o.name);
    assert.ok(Math.abs(o.beats - Math.round(o.beats)) < 1e-9, `${o.name}: ${o.beats} beats`);
    for (const e of o.ev) assert.ok(e.b >= 0 && e.b < o.beats, o.name);
  }
});

test("patterns are counted in 16ths, triplets or sextuplets", () => {
  const counts = {
    16: "1 e & a 2 e & a",
    20: "1 & 2 &",
    21: "1 trip let 2 trip let",
    30: "1 trip let 2 trip let",
    2: "1 trip let & 2 trip let &",
    7: "1 e & 2 e &",
    36: "1 & a 2 e & 3 e & a",
    39: "1 & trip let 2 & 3 trip let &",
  };
  for (const [id, count] of Object.entries(counts)) assert.equal(countOf(byId[id]), count, id);
  for (const id of ORDER) assert.match(countOf(byId[id]), /^1 .*2/, byId[id].name);
});

test("mirrored patterns swap every hand", () => {
  const o = byId[16]; // single paradiddle
  assert.deepEqual(
    o.mir.ev.map((e) => e.h),
    o.ev.map((e) => (e.h === "R" ? "L" : "R")),
  );
});

test("parser reads accents, flams, drags, rests and tuplets", () => {
  const p = parse(">fR2 dL -2 (3 R L R", 16);
  const expected = [
    { b: 0, h: "R", acc: true, g: 1 },
    { b: 0.5, h: "L", acc: false, g: 2 },
    { b: 1.25, h: "R", acc: false, g: 0 },
    { b: 1.25 + 1 / 6, h: "L", acc: false, g: 0 },
    { b: 1.25 + 2 / 6, h: "R", acc: false, g: 0 },
  ];
  assert.equal(p.ev.length, expected.length);
  p.ev.forEach((e, i) => {
    const x = expected[i];
    assert.ok(Math.abs(e.b - x.b) < 1e-9, `note ${i} at beat ${e.b}`);
    assert.deepEqual([e.h, e.acc, e.g], [x.h, x.acc, x.g]);
  });
  assert.ok(Math.abs(p.beats - 1.75) < 1e-9);
  assert.match(p.stick, /lR rrL/);
});

test("parser rejects unknown tokens", () => {
  assert.throws(() => parse("R X L", 16), /bad token X/);
});

test("one-hand parts include the grace notes played for the other hand", () => {
  assert.deepEqual(handPart(byId[20], "R"), { graces: 1, alternates: true }); // flam
  assert.deepEqual(handPart(byId[31], "L"), { graces: 2, alternates: true }); // drag
  assert.deepEqual(handPart(byId[21], "R"), { graces: 1, alternates: false }); // flam accent
  assert.deepEqual(handPart(byId[16], "R"), { graces: 0, alternates: false }); // paradiddle
  // Swiss Army triplet: every flam is on the right, so only the left plays grace notes.
  assert.deepEqual(handPart(byId[28], "R"), { graces: 0, alternates: false });
  assert.deepEqual(handPart(byId[28], "L"), { graces: 1, alternates: false });
});

// Main notes and accents as printed on the PAS International Drum Rudiments sheet, up to the point
// where the pattern repeats. Lower case = grace note, > = accent on the next note.
const PAS_SHEET = {
  1: "R L",
  2: "R L R L",
  3: "R L R L R L R L R L R L R L",
  4: "R L",
  5: "R R R L L L",
  6: "R R L L",
  7: "R R L L >R L L R R >L",
  8: ">R L L R R >L",
  9: "R R L L R R >L",
  10: "R R L L R R L L >R L L R R L L R R >L",
  11: "R R L L R R L L >R >L",
  12: "R R L L R R L L R R >L",
  13: "R R L L R R L L R R L L >R L L R R L L R R L L R R >L",
  14: "R R L L R R L L R R L L R R >L",
  15: "R R L L R R L L R R L L R R L L >R L L R R L L R R L L R R L L R R >L",
  16: ">R L R R >L R L L",
  17: ">R L R L R R >L R L R L L",
  18: ">R L R L R L R R >L R L R L R L L",
  19: ">R L R R L L",
  20: "lR rL",
  21: ">lR L R >rL R L",
  22: ">lR R >rL L",
  23: "lR >L R L lR rL >R L R rL",
  24: ">lR L R R >rL R L L",
  25: ">lR R L R >rL L R L",
  26: ">lR L R R L L >rL R L L R R",
  27: ">lR L R >rL",
  28: ">lR R L",
  29: ">lR L >rL R",
  30: ">lR L L R >rL R R L",
  31: "llR rrL",
  32: "llR >L rrL >R",
  33: "llR llR >L rrL rrL >R",
  34: "llR L >R",
  35: ">R R L R R >L L R L L",
  36: ">R llR L R R >L rrL R L L",
  37: ">R llR llR L R R >L rrL rrL R L L",
  38: "llR L R >L rrL R L >R",
  39: "llR llR L R >L rrL rrL R L >R",
  40: "llR llR llR L R >L rrL rrL rrL R L >R",
};
// The sheet prints no accents on these two; the app accents the last note of each group.
const ADDED_ACCENTS = new Set([2, 3]);

test("sticking and accents match the PAS sheet", () => {
  for (const [id, sheet] of Object.entries(PAS_SHEET)) {
    const o = byId[id];
    const marks = !ADDED_ACCENTS.has(+id);
    const played = o.ev.map(
      (e) => (marks && e.acc ? ">" : "") + (e.h === "R" ? "l" : "r").repeat(e.g) + e.h,
    );
    const once = sheet.split(" ");
    assert.equal(played.length % once.length, 0, `${o.name}: whole repeats`);
    played.forEach((n, i) => assert.equal(n, once[i % once.length], `${o.name}, note ${i + 1}`));
  }
});

test("ten stroke roll and drag paradiddle #1 use the PAS sheet's rhythm", () => {
  const onsets = (id) => byId[id].ev.map((e) => e.b);
  // Eight 32nds, two accented 16ths, 8th rest.
  assert.deepEqual(
    onsets(11).slice(0, 10),
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 10].map((n) => n / 8),
  );
  assert.equal(byId[11].beats, 4);
  // An 8th, then four 16ths.
  assert.deepEqual(
    onsets(36),
    [0, 2, 3, 4, 5, 6, 8, 9, 10, 11].map((n) => n / 4),
  );
  assert.equal(byId[36].beats, 3);
});
