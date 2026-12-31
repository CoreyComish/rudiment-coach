/** Text exports of the saved progress: the CSV spreadsheet and the "Copy data" text. */

import { byId } from "./rudiments.js";
import { unlockedIds, practiceMinutes, liveSessions, focusId, RLAB } from "./progress.js";
import { summaryShort } from "./timing.js";

export function exportCsv(SESS) {
  const q = (v) => {
    v = v == null ? "" : String(v);
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  const rows = [
    [
      "date",
      "session_minutes",
      "completed",
      "rudiment_number",
      "rudiment",
      "working_bpm",
      "rating",
      "rating_label",
      "fastest_clean_bpm",
      "unlocked_after_session",
      "notes",
      "mic_avg_ms",
      "mic_spread_ms",
      "mic_right_avg_ms",
      "mic_left_avg_ms",
      "mic_heard_pct",
      "tempo_nudge_bpm",
    ],
  ];
  liveSessions(SESS).forEach((x) =>
    (x.items || []).forEach((i) =>
      rows.push([
        x.date,
        x.mins,
        x.complete ? "yes" : "no",
        i.id,
        byId[i.id] ? byId[i.id].name : "",
        i.bpm,
        i.rating,
        RLAB[i.rating] || "",
        i.top || "",
        x.unlocked ? byId[x.unlocked].name : "",
        i.note || "",
        i.mic ? i.mic.avg : "",
        i.mic ? i.mic.sd : "",
        i.mic && i.mic.r ? i.mic.r.avg : "",
        i.mic && i.mic.l ? i.mic.l.avg : "",
        i.mic ? i.mic.heard : "",
        i.adj || "",
      ]),
    ),
  );
  return rows.map((r) => r.map(q).join(",")).join("\r\n") + "\r\n";
}
/** How far the player moved the tempo off the plan with the - and + buttons. */
const nudge = (i) => (i.adj ? ` (nudged ${i.adj > 0 ? "+" : ""}${i.adj})` : "");

/**
 * Copy data lists at most this many sessions, so the text still fits in a chat message after
 * months of practice. Up to that point it also carries the raw data and can be restored from.
 */
export const COPY_SESSIONS = 40;

export function exportText(ST, SESS, date) {
  const ids = unlockedIds(ST),
    L = [];
  L.push(`Rudiment Coach data, exported ${date}`);
  L.push(
    `Sessions: ${ST.sessions} · Minutes: ${ST.minutes} · Daily practice time: ${practiceMinutes(ST)} min · Days practiced: ${ST.days.length} · Unlocked: ${ST.unlocked}/40 · Current focus: ${byId[focusId(ST, date)].name}`,
  );
  L.push("");
  L.push(
    "Rudiments (working BPM / fastest clean BPM / sessions / clean ratings / last rating / last practiced):",
  );
  ids.forEach((id) => {
    const r = ST.r[id];
    L.push(
      `- #${id} ${byId[id].name}: ${r.bpm} / ${r.best || "-"} / ${r.n} / ${r.clean} / ${RLAB[r.last] || "-"} / ${r.lastDate || "never"}`,
    );
  });
  L.push("");
  L.push("Session log:");
  const LS2 = liveSessions(SESS);
  if (!LS2.length) L.push("(no sessions yet)");
  if (LS2.length > COPY_SESSIONS)
    L.push(`(latest ${COPY_SESSIONS} of ${LS2.length} sessions; a backup file has them all)`);
  LS2.slice(-COPY_SESSIONS).forEach((x) =>
    L.push(
      `${x.date} (${x.mins} min${x.complete ? "" : ", ended early"}): ` +
        (x.items || [])
          .map(
            (i) =>
              `${byId[i.id].name} ${i.bpm} BPM${nudge(i)} ${RLAB[i.rating]}${i.note ? " (notes: " + i.note + ")" : ""}${i.mic ? " [" + summaryShort(i.mic) + "]" : ""}`,
          )
          .join("; ") +
        (x.unlocked ? ` · unlocked ${byId[x.unlocked].name}` : ""),
    ),
  );
  if (SESS.length > LS2.length)
    L.push(
      `(${SESS.length - LS2.length} archived session(s) are left out above but kept in the raw data.)`,
    );
  L.push("");
  L.push(
    "Rules: clean (3) = +4 BPM next time, okay (2) = same (+2 if the previous rating was also okay), sloppy (1) = -4 BPM, counted from the tempo really played if it was nudged down, or nudged up and clean. Next rudiment unlocks after 2 clean ratings on the focus, or 5 sessions ending on okay or better.",
  );
  L.push("");
  L.push(
    "Mic timing (when on): avg = average offset from the click in ms (+ late, - early), spread = standard deviation, R / L = each hand's average.",
  );
  L.push("");
  if (LS2.length > COPY_SESSIONS) {
    L.push("Raw data left out because of its size. To restore, use a backup file instead.");
    return L.join("\n");
  }
  L.push("Raw data (JSON):");
  L.push(JSON.stringify({ state: ST, sessions: SESS }));
  return L.join("\n");
}
