import { test } from "node:test";
import assert from "node:assert/strict";
import {
  freshState,
  completeState,
  nextBpm,
  need,
  focusId,
  practiceMinutes,
  recordSession,
  streak,
} from "../js/progress.js";
import { ORDER } from "../js/rudiments.js";

const rate = (state, id, rating, date = "2026-03-01") =>
  recordSession(state, [], {
    date,
    ts: 1,
    mins: 10,
    complete: true,
    items: [{ id, bpm: state.r[id].bpm, rating, top: rating === 3 ? state.r[id].bpm : 0 }],
  });

test("tempo steps: clean +4, okay +0 then +2, sloppy -4 with a floor of 40", () => {
  assert.equal(nextBpm(60, 3, 0), 64);
  assert.equal(nextBpm(60, 2, 3), 60);
  assert.equal(nextBpm(60, 2, 2), 62);
  assert.equal(nextBpm(60, 1, 3), 56);
  assert.equal(nextBpm(42, 1, 1), 40);
});

test("a tempo moved with the - and + buttons counts as the tempo that was played", () => {
  assert.equal(nextBpm(60, 3, 0, -8), 56); // clean, but at 52
  assert.equal(nextBpm(60, 2, 3, -8), 52);
  assert.equal(nextBpm(60, 1, 3, -8), 48);
  assert.equal(nextBpm(60, 3, 0, 8), 68);
  assert.equal(nextBpm(60, 3, 0, 2), 64);
  assert.equal(nextBpm(60, 2, 3, 8), 60); // faster only counts when it's clean
  assert.equal(nextBpm(60, 1, 3, 8), 60);
  assert.equal(nextBpm(60, 1, 3, 2), 58);
  assert.equal(nextBpm(44, 1, 1, -8), 36); // the floor never raises a tempo
});

test("new and shaky rudiments are due for review sooner than solid ones", () => {
  const r = (n, last, lastDate = "2026-03-01") => need({ n, last, lastDate }, "2026-03-05");
  assert.ok(r(2, 3) > r(8, 3), "new before well practiced");
  assert.ok(r(8, 1) > r(8, 2) && r(8, 2) > r(8, 3), "weaker ratings first");
  assert.ok(r(8, 3, "2026-02-01") > r(2, 3), "but nothing is left for good");
});

test("the focus moves around once all 40 are learned", () => {
  const state = completeState({ ...freshState(), unlocked: 40 });
  const newest = ORDER[39];
  assert.equal(focusId(state, "2026-03-05"), newest);
  for (const id of ORDER)
    Object.assign(state.r[id], { n: 5, clean: 2, last: 3, lastDate: "2026-03-04" });
  state.r[7].last = 1;
  assert.equal(focusId(state, "2026-03-05"), 7);
});

test("the next rudiment unlocks after 2 clean ratings on the focus", () => {
  const state = freshState();
  const focus = ORDER[2];
  assert.equal(rate(state, focus, 3).unlocked, null);
  assert.equal(rate(state, focus, 3).unlocked, ORDER[3]);
  assert.equal(state.unlocked, 4);
  assert.ok(state.r[ORDER[3]].bpm > 0);
});

test("or after 5 sessions, once the last is okay or better", () => {
  const state = freshState();
  const focus = ORDER[2];
  for (let i = 0; i < 5; i++) assert.equal(rate(state, focus, 1).unlocked, null);
  assert.equal(rate(state, focus, 2).unlocked, ORDER[3]);
});

test("ratings on a review rudiment never unlock anything", () => {
  const state = freshState();
  for (let i = 0; i < 6; i++) assert.equal(rate(state, ORDER[0], 3).unlocked, null);
});

test("a session is logged once per call and its day once per date", () => {
  const state = freshState();
  const sessions = [];
  const run = { date: "2026-03-01", ts: 1, mins: 12, complete: false, items: [] };
  recordSession(state, sessions, run);
  recordSession(state, sessions, run);
  assert.equal(sessions.length, 2);
  assert.deepEqual([state.sessions, state.minutes, state.days], [2, 24, ["2026-03-01"]]);
});

test("completeState fills gaps and keeps everything else", () => {
  const state = { unlocked: 4, r: { 1: { bpm: 90, best: 88 } }, weakHand: "R", future: 1 };
  const out = completeState(state);
  assert.equal(out.r[1].bpm, 90);
  assert.equal(out.r[1].best, 88);
  assert.equal(out.r[1].n, 0);
  assert.ok(ORDER.slice(0, 4).every((id) => out.r[id].bpm > 0));
  assert.deepEqual([out.weakHand, out.future, out.days], ["R", 1, []]);
  assert.throws(() => completeState(undefined), /damaged/);
});

test("practice time is 10 to 60 minutes, 30 by default", () => {
  assert.deepEqual(
    [undefined, 5, 10, 47, 60, 90].map((dailyMinutes) => practiceMinutes({ dailyMinutes })),
    [30, 30, 10, 45, 60, 30],
  );
});

test("streak counts back from today, or from yesterday if today isn't practiced yet", () => {
  const days = ["2026-02-27", "2026-02-28", "2026-03-01"];
  assert.equal(streak(days, "2026-03-01"), 3);
  assert.equal(streak(days, "2026-03-02"), 3);
  assert.equal(streak(days, "2026-03-03"), 0);
});
