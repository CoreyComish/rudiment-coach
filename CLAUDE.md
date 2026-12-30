# Working on Rudiment Coach

Read `README.md` first: it covers features, storage keys, modules and commands.

## Rules

- **Never lose saved progress.** `state` and `sessions` fields may be added, but not renamed,
  removed or given a new meaning without a migration. New fields are optional when read.
- **This repository is public.** No personal or practice details in code, tests, docs, commits or
  pull requests. Personal settings live only in the saved state on the device.
- **Lesson and rating screens fill one iPhone screen:** no scrolling, no big blank areas.
- **The BPM changer and sheet music are the same size in every lesson.** Only the text below the
  music changes size, with "…tap for more" when it would get too small. New lesson content goes
  below the music. `test/e2e/layout.spec.js` checks this and the rule above.
- **Mic timing is a rough guide.** It never changes tempos, and the player's own rating wins.
- **Notation follows the PAS sheet.** `test/rudiments.test.js` holds the sheet's stickings.
- The look is metal, but clean and easy to read.
- The Home Screen icon stays inlined in `index.html` (an iOS 27 bug); a test keeps it in sync.

## Before pushing

1. `npm run sw` after changing any file of the app. Phones only see an update when `sw.js` changes.
2. `npm run check` and `npm run e2e`.

There is no build step: merging to `main` publishes the site.
