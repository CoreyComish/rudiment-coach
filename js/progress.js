/**
 * The saved progress and the rules that change it: tempo steps, unlocking and streaks.
 * No DOM or storage here, so it can be unit tested in Node. The data format is
 * described in backup.js; fields may be added, but never renamed or removed.
 */

import { ORDER, byId } from "./rudiments.js";
import { clampB, dstr, pdate } from "./util.js";

export const RLAB = ["", "Sloppy", "Okay", "Clean"];

const newR = (id) => ({
  bpm: byId[id].start,
  best: 0,
  n: 0,
  clean: 0,
  last: 0,
  lastDate: null,
});

export function freshState() {
  const r = {};
  ORDER.slice(0, 3).forEach((id) => (r[id] = newR(id)));
  return { v: 2, unlocked: 3, r, sessions: 0, minutes: 0, days: [] };
}

/**
 * Fills in anything missing from a loaded state, so one absent field can't break the app.
 * Existing values and unknown fields are kept. Throws if it isn't a saved state at all.
 */
export function completeState(state) {
  if (!state || typeof state !== "object" || !state.r || typeof state.r !== "object")
    throw new Error("The saved progress is damaged.");
  const out = { ...freshState(), ...state, r: { ...state.r } };
  const unlocked = Math.round(Number(state.unlocked)) || 3;
  out.unlocked = Math.max(1, Math.min(ORDER.length, unlocked));
  if (!Array.isArray(out.days)) out.days = [];
  for (const id of unlockedIds(out)) out.r[id] = { ...newR(id), ...out.r[id] };
  return out;
}

export const unlockedIds = (state) => ORDER.slice(0, state.unlocked);

/** Sessions that count: everything except an archived trial. */
export const liveSessions = (sessions) => sessions.filter((s) => !s.archived);

/** Daily practice time in minutes (a per-person setting saved with the progress): 10-60, default 30. */
export function practiceMinutes(state) {
  const m = Number(state.dailyMinutes);
  return m >= 10 && m <= 60 ? Math.round(m / 5) * 5 : 30;
}

/** Next working tempo: clean +4; okay +0, or +2 after another okay; sloppy -4 (floor 40). */
export function nextBpm(bpm, rating, previous) {
  if (rating === 3) return clampB(bpm + 4);
  if (rating === 2) return clampB(previous === 2 ? bpm + 2 : bpm);
  return clampB(Math.max(40, bpm - 4));
}

/**
 * Applies a finished (or cut short) session to `state` and adds it to `sessions`.
 * The next rudiment unlocks when the focus has 2 clean ratings, or 5 sessions with the last
 * one okay or better.
 * @returns {object} the stored session; `unlocked` is the newly unlocked rudiment or null
 */
export function recordSession(state, sessions, { date, ts, mins, complete, items }) {
  const focus = state.r[ORDER[state.unlocked - 1]];
  for (const it of items) {
    const r = state.r[it.id];
    const previous = r.last;
    r.n++;
    r.last = it.rating;
    r.lastDate = date;
    if (it.rating === 3) r.clean++;
    r.bpm = nextBpm(r.bpm, it.rating, previous);
    r.best = Math.max(r.best || 0, it.top || 0);
  }
  let unlocked = null;
  if (state.unlocked < ORDER.length && (focus.clean >= 2 || (focus.n >= 5 && focus.last >= 2))) {
    unlocked = ORDER[state.unlocked];
    state.unlocked++;
    state.r[unlocked] = state.r[unlocked] || newR(unlocked);
  }
  state.sessions++;
  state.minutes += mins;
  if (!state.days.includes(date)) state.days.push(date);
  const session = { date, ts, mins, complete, items, unlocked };
  sessions.push(session);
  return session;
}

/** Days practiced in a row up to `date` (a day not practiced yet doesn't break the streak). */
export function streak(days, date) {
  const practiced = new Set(days);
  const d = pdate(date);
  if (!practiced.has(date)) d.setDate(d.getDate() - 1);
  let n = 0;
  while (practiced.has(dstr(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
