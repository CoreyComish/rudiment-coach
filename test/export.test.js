import { test } from "node:test";
import assert from "node:assert/strict";
import { exportCsv, exportText, COPY_SESSIONS } from "../js/export.js";
import { freshState } from "../js/progress.js";
import { parseBackup } from "../js/backup.js";

const session = (i) => ({
  date: "2026-03-01",
  ts: i,
  mins: 30,
  complete: true,
  items: [{ id: 1, bpm: 60, rating: 2, top: 0, adj: -4, note: 'left "drags", a bit' }],
  unlocked: null,
});
const log = (n) => Array.from({ length: n }, (_, i) => session(i));

test("Copy data can be restored from", () => {
  const state = freshState();
  const sessions = log(COPY_SESSIONS);
  assert.deepEqual(parseBackup(exportText(state, sessions, "2026-03-02")), { state, sessions });
});

test("a long history is shortened, and says how to restore instead", () => {
  const text = exportText(freshState(), log(500), "2026-03-02");
  assert.ok(text.length < 10000, `${text.length} characters`);
  assert.match(text, /latest 40 of 500 sessions/);
  assert.throws(() => parseBackup(text), /backup file/);
});

test("exports show tempo nudges and quote notes", () => {
  assert.match(exportText(freshState(), log(1), "2026-03-02"), /60 BPM \(nudged -4\) Okay/);
  const [head, row] = exportCsv(log(1)).split("\r\n");
  assert.ok(head.endsWith(",tempo_nudge_bpm"));
  assert.ok(row.includes('"left ""drags"", a bit"') && row.endsWith(",-4"));
});
