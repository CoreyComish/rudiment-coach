import { test } from "node:test";
import assert from "node:assert/strict";
import { makePlan, planKey } from "../js/plan.js";
import { freshState, completeState } from "../js/progress.js";
import { ORDER, barBeats, cycleBeats, byId } from "../js/rudiments.js";

const DATE = "2026-03-10";
const at = (unlocked, extra) => completeState({ ...freshState(), unlocked, ...extra });
const steps = (plan) => plan.flatMap((b) => b.phases);

test("every point of the learning order gives a complete plan close to the chosen time", () => {
  for (let unlocked = 1; unlocked <= 40; unlocked++) {
    for (const dailyMinutes of [10, 15, 20, 30, 45, 60]) {
      for (const weakHand of [undefined, "L", "R"]) {
        const plan = makePlan(at(unlocked, { dailyMinutes, weakHand }), DATE);
        const minutes = plan.reduce((a, b) => a + b.secs, 0) / 60;
        const label = `${unlocked} unlocked, ${dailyMinutes} min, ${weakHand}`;
        if (unlocked > 4) assert.ok(Math.abs(minutes - dailyMinutes) <= 3, `${label}: ${minutes}`);
        assert.equal(plan.find((b) => b.kind === "rud").id, ORDER[unlocked - 1], label);
        for (const p of steps(plan)) {
          assert.ok(p.secs >= 30, label);
          assert.ok(p.bpm === 0 || (p.bpm >= 30 && p.bpm <= 260), `${label}: ${p.name} ${p.bpm}`);
        }
      }
    }
  }
});

test("reviews go to the most neglected and lowest rated rudiments", () => {
  const state = at(5);
  for (const id of ORDER.slice(0, 5)) Object.assign(state.r[id], { last: 3, lastDate: DATE });
  state.r[ORDER[1]].lastDate = "2026-03-01";
  state.r[ORDER[3]].last = 1;
  const reviews = makePlan(state, DATE).filter((b) => b.role === "Review");
  assert.deepEqual(
    reviews.map((b) => b.id),
    [ORDER[1], ORDER[3]],
  );
});

test("every length reviews older rudiments, and longer sessions review more", () => {
  const reviews = (dailyMinutes) =>
    makePlan(at(6, { dailyMinutes }), DATE).filter((b) => b.role === "Review").length;
  assert.deepEqual([10, 20, 30, 45, 60].map(reviews), [1, 1, 2, 4, 4]);
  const short = steps(makePlan(at(6, { dailyMinutes: 10, weakHand: "L" }), DATE));
  assert.ok(short.length <= 11, `${short.length} steps in 10 minutes`);
});

test("review work alternates from session to session", () => {
  const key = (sessions) => planKey(makePlan(at(3, { sessions }), DATE));
  assert.notEqual(key(0), key(1));
  assert.equal(key(0), key(2));
});

test("the ladder stops at the working tempo on a first day or after a sloppy one", () => {
  const top = (r) => {
    const state = at(5);
    Object.assign(state.r[ORDER[4]], { bpm: 70, ...r });
    return Math.max(...steps(makePlan(state, DATE)).find((p) => p.steps).steps);
  };
  assert.equal(top({ n: 0 }), 70);
  assert.equal(top({ n: 2, last: 1 }), 70);
  assert.equal(top({ n: 2, last: 2 }), 74);
});

test("timed cues always change where both the bar and the pattern start over", () => {
  for (let unlocked = 3; unlocked <= 40; unlocked++) {
    for (const p of steps(makePlan(at(unlocked, { weakHand: "L" }), DATE))) {
      if (!p.segs) continue;
      for (const seg of p.segs.list)
        assert.equal(seg.n % cycleBeats(seg.pat || p.pat), 0, `${p.pat.name}: ${seg.lab}`);
    }
  }
});

test("patterns that only fit bars of three get them", () => {
  const threes = ORDER.filter((id) => barBeats(byId[id]) === 3).sort((a, b) => a - b);
  assert.deepEqual(threes, [15, 33, 36, 39]);
  for (const id of ORDER) assert.equal(cycleBeats(byId[id]) % byId[id].beats, 0, byId[id].name);
});

test("the one-hand cues say which hand plays", () => {
  const slow = steps(makePlan(at(3, { weakHand: "L" }), DATE)).find((p) => p.segs);
  assert.deepEqual(
    slow.segs.list.map((s) => [s.hand, s.n]),
    [
      ["R", 16],
      ["L", 32],
      [undefined, 0],
    ],
  );
});
