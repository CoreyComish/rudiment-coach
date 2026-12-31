# Rudiment Coach

A daily drum rudiment practice coach for the practice pad, made for the phone.
It works through the 40 PAS International Drum Rudiments with timed sessions, a built-in
metronome, notation, adaptive tempos and, optionally, mic timing feedback.

**Open the app: <https://coreycomish.github.io/rudiment-coach/>**

<p>
  <img src="docs/today.png" width="260" alt="Today tab with the day's practice plan" />
  <img src="docs/lesson.png" width="260" alt="Lesson screen with the tempo, sheet music and instructions" />
</p>

It is a static web app: no server, no account, no tracking. It works offline once loaded and
can be added to the iPhone Home Screen.

## Features

- **Daily plan (10 to 60 min, default 30):** warm-up, a focus rudiment, one to four review
  rudiments depending on the time, and a cool-down. Under 18 minutes there are fewer steps.
  New and shaky rudiments come back for review soon, solid ones less often.
  Steps include hands separately, tempo ladders, dynamics, leading with the other hand, a gap
  click, an open–closed–open tempo sweep, accent work and interleaving.
- **Adaptive tempos:** rate each block 1–3 (sloppy, okay, clean). Clean raises the tempo 4 BPM,
  okay keeps it (or adds 2 after two okays in a row), sloppy drops it 4. A new rudiment unlocks
  after two clean ratings on the focus, or five sessions ending on okay or better. The − and +
  buttons change the tempo for the current block, and the next tempo follows what you really
  played. On a rudiment's first day, or after a sloppy one, the ladder stops at the working tempo.
- **Learning aids:** hear any step before you play it, see how to count each rudiment, and get
  your last rating and note back with the plan.
- **Metronome:** count-in, accents that follow the pattern's bars (4 beats, or 3), finishes the
  bar at the end of a step, click on quarters, 8ths or 16ths, optional pattern playback, and it
  keeps sounding with the iPhone's silent switch on.
- **Mic timing (optional, beta):** listens to the pad and shows roughly how early or late your
  hits are against the click, for each hand. See [How mic timing works](#how-mic-timing-works).
- **Progress:** streak, calendar, tempo chart per rudiment, CSV export, and "Copy data" text for
  getting a review of your progress from an AI assistant or a teacher.
- **Backup and restore:** download a JSON backup and restore it later or on another device. The
  app reminds you after 5 sessions without a backup.

## Install on iPhone

1. Open <https://coreycomish.github.io/rudiment-coach/> in Safari.
2. Tap **Share**, then **Add to Home Screen**.
3. Open it from the Home Screen from then on.

On iPhone a Home Screen app keeps its own storage, separate from Safari. Restore a backup from
inside the Home Screen app, not from a Safari tab.

Updates download in the background and never interrupt a session. If you're waiting for one, close
the app and open it again.

## Your data

Progress is stored only in the browser on your device (`localStorage`), never sent anywhere.
Removing the app from the Home Screen or clearing website data deletes it, so download a backup
now and then (**Options › Your data › Back up**) and keep it in iCloud Drive or similar.
**Restore** accepts a backup file, or the text from **Copy data** while there are at most 40
sessions (after that the text lists only the latest 40, to stay short enough for a chat).

If the phone closes the app mid-session, you can resume the same day. After that, the blocks you
already rated are saved as a shortened session.

Storage keys:

| Key                                | Contents                                                       |
| ---------------------------------- | -------------------------------------------------------------- |
| `rudiment-coach-v1`                | `{state, sessions}`: all progress                              |
| `rudiment-coach-run`               | today's session in progress, for resuming                      |
| `rudiment-coach-mic`               | mic settings: on/off, sensitivity, calibration                 |
| `rudiment-coach-backup`            | when the last backup was made, for the reminder                |
| `rudiment-coach-v1-before-restore` | what was on the device before the last restore (a safety copy) |

## How mic timing works

The microphone feeds a high-pass filter (3 kHz) and an `AudioWorklet` onset detector
([`mic-worklet.js`](mic-worklet.js)), which reports the sample-accurate time of each stick
attack. The mic shares the metronome's `AudioContext`, so hits and clicks are on one clock.
Each hit is matched to the nearest expected note of the pattern (the last hit in the window for
flams and drags, whose grace notes sound first), within half the distance to the neighbouring
note and at most 100 ms. While one hand plays alone, only that hand's notes are expected.

The unknown is the total delay from a scheduled click to the mic hearing a hit played with it.
Calibration measures it in one of two ways:

- **Speaker:** the mic listens to the phone's own clicks, which measures the delay directly.
  It also checks whether the practice click leaks into the mic; if it does, quiet sounds that
  land exactly on a click are ignored.
- **Play along:** you play 16 strokes with the click (for headphones, where the mic can't hear
  the click). This assumes you play with the click, so its accuracy depends on your playing.

Flams and drags (grace notes blur the attack), buzz strokes and notes less than 100 ms apart
(fast rolls, quick doubles) are hard to time from a phone mic. They are still timed, but a block
made mostly of them is flagged as a rough guide. The averages use medians and a robust spread,
so a few false hits don't swing them. If you rate a block clean while the mic heard it very
differently (more than 30 ms off on average, a spread over 35 ms, or under 70% of notes heard),
the mic numbers for that block are not saved; a checkbox on the rating screen overrides this
either way. The numbers never change the plan; only your own ratings do.

While the mic is on, the click switches to a soft sine tone with almost no energy above 3 kHz,
and pattern playback is turned off, so the app's own sounds are not mistaken for hits.
Wired headphones give the cleanest results.

## Development

The app is plain HTML, CSS and JavaScript modules with no build step.

```sh
npm install         # dev tools only: Prettier, ESLint, Playwright
npm run check       # formatting, lint, sw.js and unit tests
npm run e2e         # browser tests (first: npx playwright install chromium webkit)
npm run sw          # update sw.js: run after changing any file of the app
node test/e2e/server.js   # serve locally at http://localhost:4173
```

The microphone needs a secure context: `localhost` or HTTPS. Merging to `main` publishes the site
with GitHub Pages. [`CLAUDE.md`](CLAUDE.md) lists the rules for changing the app.

| Path              | Purpose                                                      |
| ----------------- | ------------------------------------------------------------ |
| `index.html`      | markup                                                       |
| `css/app.css`     | styles                                                       |
| `js/app.js`       | session runner, views, backup and restore UI                 |
| `js/progress.js`  | saved progress and the tempo and unlock rules (unit tested)  |
| `js/plan.js`      | the daily plan (unit tested)                                 |
| `js/export.js`    | CSV and Copy data text (unit tested)                         |
| `js/update.js`    | switching to a new version at a safe moment                  |
| `js/rudiments.js` | the 40 rudiments, learning order and pattern parser          |
| `js/audio.js`     | metronome and pattern playback                               |
| `js/mic.js`       | microphone, hit matching, calibration                        |
| `js/timing.js`    | pure timing maths (unit tested)                              |
| `js/backup.js`    | storage, backup files and restore parsing (unit tested)      |
| `mic-worklet.js`  | onset detector running on the audio thread                   |
| `sw.js`           | offline support: one complete version, served from the phone |
| `scripts/`        | generates the file list and version in `sw.js`               |
| `docs/`           | screenshots for this page                                    |
| `test/`           | unit tests (`node --test`)                                   |
| `test/e2e/`       | browser tests: sessions, iPhone layouts, offline and updates |

## Credits

- Notation rendered with [abcjs](https://github.com/paulrosen/abcjs) (MIT), vendored in `vendor/`.
- Fonts: Barlow, Barlow Condensed, Atkinson Hyperlegible and Big Shoulders Display, all under the
  SIL Open Font License (see [`fonts/README.md`](fonts/README.md)).
- Rudiment names and numbering follow the Percussive Arts Society's 40 International Drum
  Rudiments.
