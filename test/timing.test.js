import { test } from "node:test";
import assert from "node:assert/strict";
import {
  median,
  patternGap,
  matchWindow,
  noteSpacing,
  isTricky,
  looksOff,
  matchNote,
  newTally,
  addToTally,
  summarize,
  summaryShort,
  msWord,
} from "../js/timing.js";
import { byId } from "../js/rudiments.js";

test("median of odd and even lists", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test("pattern gap and match window", () => {
  const singles = byId[1]; // 16th notes
  assert.equal(patternGap(singles), 0.25);
  // 16ths at 60 BPM are 250 ms apart: window is capped at 100 ms
  assert.equal(matchWindow(0.25), 0.1);
  // at 120 BPM they are 125 ms apart: window is 45% of that
  assert.ok(Math.abs(matchWindow(0.125) - 0.05625) < 1e-9);
});

test("flams, drags, buzzes and fast notes are flagged as tricky", () => {
  const flamTap = byId[22]; // >fR R >fL L
  const [flam, tap] = flamTap.ev;
  assert.equal(noteSpacing(flamTap, tap), 0.25);
  assert.equal(isTricky(flam, 0.25), true); // grace note
  assert.equal(isTricky(tap, 0.25), false);
  assert.equal(isTricky(tap, 0.08), true); // too fast to separate
  assert.equal(isTricky(byId[4].ev[0], 0.5), true); // buzz
  // sextuplet 16ths inside the single stroke four
  const ssf = byId[2];
  assert.ok(Math.abs(noteSpacing(ssf, ssf.ev[0]) - 1 / 6) < 1e-9);
});

test("matchNote takes the first hit for a buzz stroke", () => {
  const note = { t: 2, w: 0.1, g: 0, z: true };
  const hits = [{ t: 2.01 }, { t: 2.03 }, { t: 2.0 }];
  assert.equal(matchNote(note, hits, 0).hit, hits[2]);
});

test("a mostly tricky block is marked rough, and odd numbers look off", () => {
  const t = newTally();
  for (let i = 0; i < 10; i++) addToTally(t, "R", 3, i < 6);
  const s = summarize(t);
  assert.equal(s.rough, true);
  assert.match(summaryShort(s), /^mic \(rough\)/);
  assert.equal(looksOff(s), false);
  assert.equal(looksOff({ ...s, avg: 45 }), true);
  assert.equal(looksOff({ ...s, heard: 50 }), true);
});

test("robust stats shrug off a stray hit", () => {
  const t = newTally();
  for (const ms of [2, -3, 4, 0, 1, -2, 3, 2, 90]) addToTally(t, "R", ms);
  const s = summarize(t);
  assert.equal(s.avg, 2);
  assert.ok(s.sd <= 4, `spread ${s.sd}`);
});

test("matchNote picks the closest hit, after removing the delay", () => {
  const delay = 0.15;
  const note = { t: 10, w: 0.08, g: 0 };
  const hits = [{ t: 10.1 }, { t: 10.17 }, { t: 10.4 }];
  const m = matchNote(note, hits, delay);
  assert.equal(m.hit, hits[1]);
  assert.ok(Math.abs(m.offset - 0.02) < 1e-9); // 20 ms late
});

test("matchNote takes the last hit for flams (grace note first)", () => {
  const note = { t: 5, w: 0.1, g: 1 };
  const hits = [{ t: 4.97 }, { t: 5.004 }];
  assert.equal(matchNote(note, hits, 0).hit, hits[1]);
});

test("matchNote skips used hits and hits outside the window", () => {
  const note = { t: 1, w: 0.05, g: 0 };
  assert.equal(matchNote(note, [{ t: 1.0, used: true }, { t: 1.2 }], 0), null);
});

test("summary needs enough hits and splits the hands", () => {
  const t = newTally();
  for (let i = 0; i < 6; i++) addToTally(t, "R", 4);
  assert.equal(summarize(t), null);
  for (let i = 0; i < 6; i++) addToTally(t, "L", 20);
  addToTally(t, "L", null); // a missed note
  const s = summarize(t);
  assert.equal(s.n, 13);
  assert.equal(s.heard, 92);
  assert.equal(s.avg, 12);
  assert.equal(s.r.avg, 4);
  assert.equal(s.l.avg, 20);
  assert.equal(summaryShort(s), "mic avg +12 ms, spread 12 ms, R +4 / L +20 ms, heard 92%");
});

test("msWord", () => {
  assert.equal(msWord(3), "on time");
  assert.equal(msWord(-14), "14 ms early");
  assert.equal(msWord(9), "9 ms late");
});
