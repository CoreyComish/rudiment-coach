/**
 * Pure timing maths for the mic feature: matching detected hits to the notes
 * the metronome expected, and summarising how early or late they were.
 * No DOM or audio here, so it can be unit tested in Node.
 */

export const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

export const sdev = (a) => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((v) => (v - m) ** 2)));
};

export const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Smallest gap between neighbouring notes of a pattern, in beats (cached on the pattern). */
export function patternGap(pat) {
  if (pat._gap) return pat._gap;
  const b = pat.ev.map((e) => e.b);
  let gap = pat.beats;
  for (let i = 0; i < b.length; i++) {
    const d = (i < b.length - 1 ? b[i + 1] : b[0] + pat.beats) - b[i];
    if (d > 1e-6 && d < gap) gap = d;
  }
  pat._gap = gap;
  return gap;
}

/** Robust spread: the median absolute deviation, scaled to match a standard deviation. */
export const robustSpread = (a) => {
  const m = median(a);
  return 1.4826 * median(a.map((v) => Math.abs(v - m)));
};

/** Notes closer together than this (seconds) are hard for the mic to tell apart. */
export const MIN_SPACING = 0.1;

/** Beats from a note to its nearest neighbour in the (repeating) pattern, cached per pattern. */
export function noteSpacing(pat, e) {
  if (!pat._space) {
    const b = pat.ev.map((x) => x.b);
    const n = b.length;
    pat._space = new Map(
      pat.ev.map((x, i) => {
        if (n < 2) return [x, pat.beats];
        const prev = i > 0 ? b[i] - b[i - 1] : b[0] + pat.beats - b[n - 1];
        const next = i < n - 1 ? b[i + 1] - b[i] : b[0] + pat.beats - b[i];
        return [x, Math.min(prev, next)];
      }),
    );
  }
  return pat._space.get(e) ?? patternGap(pat);
}

/**
 * Whether a note is hard to time from a phone mic: buzz strokes (no single clean attack),
 * flams and drags (grace notes blur the attack), and notes close to a neighbour
 * (fast rolls, quick doubles), where stray sounds are easily mistaken for the note.
 * They are still timed, but their results are flagged as rough.
 * @param {object} e pattern event; @param {number} spacing seconds to the nearest note
 */
export const isTricky = (e, spacing) => !!(e.z || e.g || spacing < MIN_SPACING);

/**
 * How far (seconds) a hit may land from its note and still count as that note:
 * under half the distance to the nearest note, and never more than 100 ms.
 */
export const matchWindow = (spacing) => Math.min(0.1, 0.45 * spacing);

/**
 * Finds the detected hit that belongs to an expected note.
 * @param {{t:number,w:number,g:number,z?:boolean}} note expected note: time, window, grace notes (0-2), buzz
 * @param {{t:number,used?:boolean}[]} hits detected hits, on the same clock
 * @param {number} delay total delay from a scheduled click to the mic hearing a matching hit
 * @returns {{hit:object, offset:number}|null} offset in seconds, negative = early
 */
export function matchNote(note, hits, delay) {
  let best = null;
  let bestOff = 0;
  for (const h of hits) {
    if (h.used) continue;
    const off = h.t - delay - note.t;
    if (off < -note.w || off > note.w) continue;
    // Flams and drags: the grace notes sound first, so the main note is the last hit in the window.
    // Buzz strokes: only the start of the buzz has a clear attack, so take the first hit.
    const better =
      !best || (note.g ? h.t > best.t : note.z ? h.t < best.t : Math.abs(off) < Math.abs(bestOff));
    if (better) {
      best = h;
      bestOff = off;
    }
  }
  return best ? { hit: best, offset: bestOff } : null;
}

/** Running tally for a step or block. Offsets are in milliseconds. */
export const newTally = () => ({ n: 0, hit: 0, tricky: 0, errs: [], R: [], L: [] });

/** Adds one expected note: its offset in ms, or null if no hit was heard for it. */
export function addToTally(tally, hand, ms, tricky = false) {
  tally.n++;
  if (tricky) tally.tricky++;
  if (ms == null) return;
  tally.hit++;
  tally.errs.push(ms);
  (hand === "L" ? tally.L : tally.R).push(ms);
}

/**
 * Compact summary saved with a rated block, as the optional "mic" field of a session item:
 * {n, heard (%), avg (ms, + = late), sd (ms), r?:{avg,sd}, l?:{avg,sd}, rough?: true}.
 * rough = most notes were flams, drags, buzzes or fast notes, which the mic times poorly.
 * avg is the median and sd a robust spread (scaled median absolute deviation), so a few
 * false hits from room noise or grace notes don't swing the numbers.
 * Returns null when too few notes were timed to say anything.
 */
export function summarize(tally) {
  if (!tally || tally.hit < 8) return null;
  const r = Math.round;
  const stat = (a) => ({ avg: r(median(a)), sd: r(robustSpread(a)) });
  const all = stat(tally.errs);
  const out = { n: tally.n, heard: r((tally.hit / tally.n) * 100), avg: all.avg, sd: all.sd };
  if (tally.R.length >= 4) out.r = stat(tally.R);
  if (tally.L.length >= 4) out.l = stat(tally.L);
  if (tally.tricky > tally.n / 2) out.rough = true;
  return out;
}

/**
 * True when the mic's numbers look unlike a clean performance. If the player rated the
 * block clean anyway, their ears win and the mic numbers are not saved.
 */
export const looksOff = (m) => !!m && (Math.abs(m.avg) > 30 || m.sd > 35 || m.heard < 70);

export const msWord = (v) =>
  Math.abs(v) <= 5 ? "on time" : Math.abs(v) + " ms " + (v < 0 ? "early" : "late");

const signed = (v) => (v > 0 ? "+" : "") + v;

/** One readable sentence for the rating and results screens. */
export function summaryText(m) {
  if (!m) return "";
  let t =
    (m.rough ? "Rough guide only (flams, drags, buzzes or fast notes). " : "") +
    `Roughly ${msWord(m.avg)}, spread \u00b1${m.sd} ms, heard ${m.heard}% of the timed notes.`;
  if (m.r && m.l)
    t += ` Right hand ${msWord(m.r.avg)} (\u00b1${m.r.sd}), left hand ${msWord(m.l.avg)} (\u00b1${m.l.sd}).`;
  return t;
}

/** Short form for Copy data and CSV-style logs. */
export function summaryShort(m) {
  if (!m) return "";
  const hands = m.r && m.l ? `, R ${signed(m.r.avg)} / L ${signed(m.l.avg)} ms` : "";
  return `mic${m.rough ? " (rough)" : ""} avg ${signed(m.avg)} ms, spread ${m.sd} ms${hands}, heard ${m.heard}%`;
}
