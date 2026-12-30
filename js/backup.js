/**
 * Saved progress: the on-device store, backup files, and restoring from a
 * backup or from the "Copy data" text of the original Claude artifact version.
 *
 * Data format (unchanged from the artifact version, so backups move both ways):
 *   localStorage "rudiment-coach-v1" = {state, sessions}
 *   state   = {v, unlocked, r:{id:{bpm,best,n,clean,last,lastDate}}, sessions, minutes, days[], archive?}
 *   session = {date, ts, mins, complete, items:[{id,bpm,rating,top,note?,mic?,adj?}], unlocked, archived?}
 */

export const STORE_KEY = "rudiment-coach-v1";
export const RUN_KEY = "rudiment-coach-run";
/** When the last backup file was saved: {at: ISO time, sessions: how many it held}. */
export const BACKUP_KEY = "rudiment-coach-backup";
/** The data that was on this device before the last restore, kept as a safety net. */
export const PREV_KEY = "rudiment-coach-v1-before-restore";

export function readStore(storage = localStorage) {
  const raw = storage.getItem(STORE_KEY);
  if (!raw) return null;
  const d = JSON.parse(raw);
  return { state: d.state, sessions: d.sessions || [] };
}

export function writeStore(state, sessions, storage = localStorage) {
  storage.setItem(STORE_KEY, JSON.stringify({ state, sessions }));
}

/** Full backup file contents (same shape as the artifact version's JSON backup). */
export function backupJson({ state, sessions, startDate, order }, now = new Date()) {
  return JSON.stringify(
    {
      app: "Rudiment Coach",
      format: 1,
      exported: now.toISOString(),
      startDate,
      learningOrder: order,
      state,
      sessions,
    },
    null,
    2,
  );
}

const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);

/** Throws a readable Error if this isn't Rudiment Coach progress. */
export function validate(state, sessions) {
  const bad = (why) => {
    throw new Error("This doesn't look like Rudiment Coach data: " + why + ".");
  };
  if (!isObj(state)) bad("no saved state");
  if (!Number.isInteger(state.unlocked) || state.unlocked < 1 || state.unlocked > 40)
    bad("the number of unlocked rudiments is missing");
  if (!isObj(state.r)) bad("the rudiment tempos are missing");
  for (const [id, r] of Object.entries(state.r)) {
    if (!(+id >= 1 && +id <= 40) || !isObj(r) || typeof r.bpm !== "number")
      bad("rudiment " + id + " has no tempo");
  }
  if (!Array.isArray(state.days)) bad("the practice days are missing");
  if (!Array.isArray(sessions)) bad("the session list is missing");
  for (const s of sessions) {
    if (!isObj(s) || typeof s.date !== "string" || !Array.isArray(s.items || []))
      bad("a session is damaged");
  }
}

/** Pulls the first complete JSON object that starts at index i (string-aware brace matching). */
function jsonObjectAt(text, i) {
  let depth = 0;
  let inStr = false;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (inStr) {
      if (c === "\\") j++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(i, j + 1);
  }
  return null;
}

/**
 * Reads progress from any of: a JSON backup file, the Copy data text
 * (summary plus "Raw data (JSON):"), or a bare {state, sessions} object.
 * @returns {{state:object, sessions:object[]}}
 */
export function parseBackup(text) {
  text = String(text || "").trim();
  if (!text) throw new Error("Nothing to restore: paste the text or choose a file first.");
  let obj = null;
  try {
    obj = JSON.parse(text);
  } catch {
    const marker = text.indexOf("Raw data (JSON):");
    const from = marker >= 0 ? text.indexOf("{", marker) : text.indexOf('{"state"');
    const chunk = from >= 0 ? jsonObjectAt(text, from) : null;
    if (chunk) {
      try {
        obj = JSON.parse(chunk);
      } catch {
        obj = null;
      }
    }
  }
  if (!isObj(obj) && text.includes("Raw data left out"))
    throw new Error("That text is a summary only. Restore from a backup file instead.");
  if (!isObj(obj))
    throw new Error(
      "Couldn't find Rudiment Coach data in that. Paste the whole Copy data text, or choose a backup file.",
    );
  const state = obj.state;
  const sessions = obj.sessions || [];
  validate(state, sessions);
  return { state, sessions };
}

/** One-line description of a backup, shown before restoring it. */
export function describe({ state, sessions }, nameOf) {
  const live = sessions.filter((s) => !s.archived);
  const last = live.length ? live[live.length - 1].date : null;
  return (
    `${live.length} session${live.length === 1 ? "" : "s"} over ${state.days.length} day${state.days.length === 1 ? "" : "s"}, ` +
    `${state.unlocked} of 40 rudiments unlocked, focus ${nameOf(state.unlocked)}` +
    (last ? `, last practiced ${last}` : "")
  );
}
