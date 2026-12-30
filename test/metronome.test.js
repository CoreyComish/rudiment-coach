import { test } from "node:test";
import assert from "node:assert/strict";
import { A, isDownbeat, gapOff, placeAt } from "../js/audio.js";
import { byId } from "../js/rudiments.js";

const downbeats = (n) => Array.from({ length: n }, (_, b) => b).filter(isDownbeat);

test("the click's accent follows the pattern's bars", () => {
  Object.assign(A, { segs: null, off: 0, base: byId[16] });
  assert.deepEqual(downbeats(12), [0, 4, 8]);
  A.base = byId[33]; // double drag tap: bars of three
  assert.deepEqual(downbeats(12), [0, 3, 6, 9]);
});

test("the gap click is silent every other bar", () => {
  Object.assign(A, { gap: true, base: byId[33] });
  assert.deepEqual([0, 2, 3, 5, 6].map(gapOff), [false, false, true, true, false]);
  A.gap = false;
});

test("switching rudiments switches the bars, also after resuming partway", () => {
  const segs = { repeat: true, list: [{ n: 12, pat: byId[33] }, { n: 16, pat: byId[16] }] }; // prettier-ignore
  Object.assign(A, { segs, off: 0, base: byId[33] });
  assert.deepEqual(downbeats(31), [0, 3, 6, 9, 12, 16, 20, 24, 28]);
  A.off = 16;
  assert.deepEqual(downbeats(13), [0, 4, 8, 12]);
  assert.equal(placeAt(12).pat, byId[33]);
});
