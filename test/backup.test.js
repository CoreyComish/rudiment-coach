import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBackup, backupJson, describe, readStore, writeStore } from "../js/backup.js";

const state = {
  v: 2,
  unlocked: 3,
  r: {
    1: { bpm: 70, best: 66, n: 3, clean: 1, last: 2, lastDate: "2026-03-18" },
    6: { bpm: 60, best: 0, n: 2, clean: 0, last: 1, lastDate: "2026-03-17" },
    16: { bpm: 62, best: 0, n: 3, clean: 0, last: 2, lastDate: "2026-03-18" },
  },
  sessions: 2,
  minutes: 58,
  days: ["2026-03-15", "2026-03-18"],
};
const sessions = [
  { date: "2026-03-14", ts: 1, mins: 5, complete: false, items: [], archived: true },
  {
    date: "2026-03-15",
    ts: 2,
    mins: 30,
    complete: true,
    items: [{ id: 16, bpm: 60, rating: 2, top: 0, note: "doubles uneven" }],
  },
  { date: "2026-03-18", ts: 3, mins: 28, complete: true, items: [] },
];
const nameOf = (n) => ["Single stroke roll", "Double stroke open roll", "Single paradiddle"][n - 1];

test("restores from a JSON backup file", () => {
  const text = backupJson({ state, sessions, startDate: "2026-03-15", order: [1, 6, 16] });
  const out = parseBackup(text);
  assert.deepEqual(out.state, state);
  assert.deepEqual(out.sessions, sessions);
});

test("restores from Copy data text (summary followed by raw JSON)", () => {
  const text = [
    "Rudiment Coach data, exported 2026-03-18",
    "Sessions: 2 · Minutes: 58",
    "Session log:",
    '2026-03-15 (30 min): Single paradiddle 60 BPM Okay (notes: has a } brace and "quotes")',
    "",
    "Raw data (JSON):",
    JSON.stringify({ state, sessions }),
  ].join("\n");
  const out = parseBackup(text);
  assert.equal(out.state.unlocked, 3);
  assert.equal(out.sessions.length, 3);
});

test("finds the data even with chat text around it", () => {
  const text = "Here you go:\n" + JSON.stringify({ state, sessions }) + "\nthanks!";
  assert.equal(parseBackup(text).sessions.length, 3);
});

test("rejects things that aren't progress", () => {
  assert.throws(() => parseBackup(""), /Nothing to restore/);
  assert.throws(() => parseBackup("hello"), /Couldn't find/);
  assert.throws(() => parseBackup('{"state":{"unlocked":99}}'), /unlocked/);
  assert.throws(
    () => parseBackup(JSON.stringify({ state: { ...state, r: { 1: {} } }, sessions })),
    /rudiment 1/,
  );
});

test("describe counts only live (not archived) sessions", () => {
  assert.equal(
    describe({ state, sessions }, nameOf),
    "2 sessions over 2 days, 3 of 40 rudiments unlocked, focus Single paradiddle, last practiced 2026-03-18",
  );
});

test("store round trip keeps the original key and shape", () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.equal(readStore(storage), null);
  writeStore(state, sessions, storage);
  assert.deepEqual(JSON.parse(mem.get("rudiment-coach-v1")), { state, sessions });
  assert.deepEqual(readStore(storage), { state, sessions });
});
