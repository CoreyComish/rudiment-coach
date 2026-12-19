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

/**
 * How far (seconds) a hit may land from its note and still count as that note:
 * under half the distance to the neighbouring note, and never more than 100 ms.
 */
export const matchWindow = (pat, bpm) => Math.min(0.1, (0.45 * patternGap(pat) * 60) / bpm);

/**
 * Finds the detected hit that belongs to an expected note.
 * @param {{t:number,w:number,g:number}} note expected note: time, window, grace notes (0-2)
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
    const better = !best || (note.g ? h.t > best.t : Math.abs(off) < Math.abs(bestOff));
    if (better) {
      best = h;
      bestOff = off;
    }
  }
  return best ? { hit: best, offset: bestOff } : null;
}

/** Running tally for a step or block. Offsets are in milliseconds. */
export const newTally = () => ({ n: 0, hit: 0, errs: [], R: [], L: [] });

export function addToTally(tally, hand, ms) {
  tally.n++;
  if (ms == null) return;
  tally.hit++;
  tally.errs.push(ms);
  (hand === "L" ? tally.L : tally.R).push(ms);
}

/**
 * Compact summary saved with a rated block, as the optional "mic" field of a session item:
 * {n, heard (%), avg (ms, + = late), sd (ms), r?:{avg,sd}, l?:{avg,sd}}.
 * Returns null when too few hits were heard to say anything.
 */
export function summarize(tally) {
  if (!tally || tally.hit < 8) return null;
  const r = Math.round;
  const out = {
    n: tally.n,
    heard: r((tally.hit / tally.n) * 100),
    avg: r(mean(tally.errs)),
    sd: r(sdev(tally.errs)),
  };
  if (tally.R.length >= 4) out.r = { avg: r(mean(tally.R)), sd: r(sdev(tally.R)) };
  if (tally.L.length >= 4) out.l = { avg: r(mean(tally.L)), sd: r(sdev(tally.L)) };
  return out;
}

export const msWord = (v) =>
  Math.abs(v) <= 5 ? "on time" : Math.abs(v) + " ms " + (v < 0 ? "early" : "late");

const signed = (v) => (v > 0 ? "+" : "") + v;

/** One readable sentence for the rating and results screens. */
export function summaryText(m) {
  if (!m) return "";
  let t = `On average ${msWord(m.avg)}, spread \u00b1${m.sd} ms, heard ${m.heard}% of notes.`;
  if (m.r && m.l)
    t += ` Right hand ${msWord(m.r.avg)} (\u00b1${m.r.sd}), left hand ${msWord(m.l.avg)} (\u00b1${m.l.sd}).`;
  return t;
}

/** Short form for Copy data and CSV-style logs. */
export function summaryShort(m) {
  if (!m) return "";
  const hands = m.r && m.l ? `, R ${signed(m.r.avg)} / L ${signed(m.l.avg)} ms` : "";
  return `mic avg ${signed(m.avg)} ms, spread ${m.sd} ms${hands}, heard ${m.heard}%`;
}
