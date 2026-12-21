import { test } from "node:test";
import assert from "node:assert/strict";
import { RUD, ORDER, byId, parse, handPart } from "../js/rudiments.js";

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
