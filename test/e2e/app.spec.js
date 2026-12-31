import { test, expect } from "@playwright/test";

/** Local date as YYYY-MM-DD, `days` ago. */
const day = (days = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
};
const rudiment = (bpm) => ({ bpm, best: 0, n: 1, clean: 0, last: 2, lastDate: day(3) });
const progress = (extra) => ({
  state: {
    v: 2,
    unlocked: 3,
    r: { 1: rudiment(66), 6: rudiment(60), 16: rudiment(62) },
    sessions: 1,
    minutes: 30,
    days: [day(3)],
    ...extra,
  },
  sessions: [{ date: day(3), ts: 1, mins: 30, complete: true, items: [], unlocked: null }],
});

/** Opens the app with the given localStorage contents. */
async function open(page, stored = {}) {
  await page.goto("/README.md"); // same origin, without starting the app
  await page.evaluate((items) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, JSON.stringify(v));
  }, stored);
  await page.goto("/");
  await expect(page.locator("#status")).not.toHaveText(/Loading/);
}
const store = (page, key = "rudiment-coach-v1") =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);

/** Skips to the end of the current block. */
async function skipBlock(page) {
  const title = await page.locator("#rTitle").textContent();
  while (
    (await page.locator("#run").isVisible()) &&
    (await page.locator("#rTitle").textContent()) === title
  )
    await page.locator("#bSkip").click();
}

test("a whole session saves its ratings and sets the next tempos", async ({ page }) => {
  await open(page, { "rudiment-coach-v1": progress() });
  await page.locator("#startBtn").click();
  await expect(page.locator("#rPaused")).toContainText("Tap Play");
  await skipBlock(page); // warm-up
  await page.locator("#bm").click();
  await page.locator("#bm").click();
  await skipBlock(page); // focus
  await page.locator('#rbtns [data-r="3"]').click();
  await page.locator("#noteIn").fill("felt good");
  await page.locator("#rateGo").click();
  for (const rating of [2, 1]) {
    await skipBlock(page);
    await page.locator(`#rbtns [data-r="${rating}"]`).click();
    await page.locator("#rateGo").click();
  }
  await skipBlock(page); // cool-down
  await expect(page.locator("#saveMsg")).toHaveText("Saved on this device.");

  const { state, sessions } = await store(page);
  expect(sessions).toHaveLength(2);
  expect(sessions[1]).toMatchObject({ date: day(), complete: true });
  expect(sessions[1].items[0]).toEqual({
    id: 16,
    bpm: 62,
    rating: 3,
    top: 58,
    note: "felt good",
    adj: -4,
  });
  expect(state.r[16].bpm).toBe(62); // clean at 58, so +4 from there
  expect(sessions[1].items.map((i) => state.r[i.id].bpm - i.bpm)).toEqual([0, 2, -4]);
  expect(await store(page, "rudiment-coach-run")).toBeNull();
  await page.locator("#doneOk").click();
  await expect(page.locator("#dayTitle")).toContainText("Tomorrow · Day 3");
});

test("a session resumes where it was left", async ({ page }) => {
  await open(page, { "rudiment-coach-v1": progress() });
  await page.locator("#startBtn").click();
  await page.locator("#bSkip").click();
  await page.locator("#bSkip").click();
  const step = await page.locator("#rPhase").textContent();
  await page.reload();
  await expect(page.locator("#startBtn")).toHaveText("Resume session");
  await page.locator("#startBtn").click();
  await expect(page.locator("#rPhase")).toHaveText(step);
});

test("blocks rated in a session the phone closed are kept the next day", async ({ page }) => {
  const run = {
    date: day(1),
    at: Date.now() - 20 * 36e5,
    bi: 2,
    pi: 0,
    left: 60,
    elapsed: 840,
    ratings: { 1: { id: 16, bpm: 62, rating: 3, top: 62 } },
    rate: false,
    mins: 30,
  };
  await open(page, { "rudiment-coach-v1": progress(), "rudiment-coach-run": run });
  await expect(page.locator("#banner")).toContainText("was saved with 1 rated block.");
  await page.reload(); // and only once
  const { state, sessions } = await store(page);
  expect(sessions).toHaveLength(2);
  expect(sessions[1]).toMatchObject({ date: day(1), mins: 14, complete: false });
  expect(state.r[16]).toMatchObject({ bpm: 66, lastDate: day(1) });
  expect(state.days).toEqual([day(3), day(1)]);
});

test("damaged progress is never overwritten", async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.setItem("rudiment-coach-v1", '{"state":{"unlo'));
  await page.reload();
  await expect(page.locator("#status")).toContainText("Couldn't load");
  await expect(page.locator("#startBtn")).toBeDisabled();
  await page.locator("#t-options").click();
  await page.locator("#weakSel").selectOption("L");
  await expect(page.locator("#planMsg")).toContainText("Couldn't save");
  expect(await page.evaluate(() => localStorage.getItem("rudiment-coach-v1"))).toBe(
    '{"state":{"unlo',
  );
});

test("restore brings progress back and clears the backup reminder", async ({ page }) => {
  await open(page);
  await page.locator("#t-options").click();
  await page.locator("#restoreOpen").click();
  const data = progress({ weakHand: "R" });
  data.sessions = Array.from({ length: 6 }, (_, i) => ({ ...data.sessions[0], ts: i }));
  await page.locator("#restoreText").fill(JSON.stringify(data));
  await page.locator("#restoreCheck").click();
  await page.locator("#restoreGo").click();
  await expect(page.locator("#restoreMsg")).toContainText("Restored");
  expect(await store(page)).toEqual(data);
  await expect(page.locator("#status")).not.toContainText("backup");

  await page.evaluate(() => localStorage.removeItem("rudiment-coach-backup"));
  await page.reload();
  await expect(page.locator("#status")).toContainText("6 sessions aren't in a backup yet");
});

test("a session saved for another plan isn't resumed, but its ratings are kept", async ({
  page,
}) => {
  const run = {
    date: day(),
    at: Date.now(),
    bi: 2,
    pi: 0,
    left: 60,
    elapsed: 840,
    ratings: { 1: { id: 16, bpm: 62, rating: 3, top: 62 } },
    mins: 30,
    plan: "older version",
  };
  await open(page, { "rudiment-coach-v1": progress(), "rudiment-coach-run": run });
  await page.locator("#startBtn").click();
  await expect(page.locator("#rTitle")).toHaveText("Warm-up");
  expect((await store(page)).sessions[1].items).toEqual([run.ratings[1]]);
});

test("a step can be heard before it's played", async ({ page }) => {
  await open(page, { "rudiment-coach-v1": progress() });
  await page.locator("#startBtn").click();
  const hear = page.locator("#bBack");
  await expect(hear).toHaveText("Hear it");
  await hear.click();
  await expect(hear).toHaveText("Stop");
  await expect(page.locator("#rPaused")).toContainText("Listen first");
  await page.waitForTimeout(1200);
  await expect(page.locator("#rClock")).toHaveText("2:00");
  await page.locator("#bPause").click(); // straight from listening to playing
  await expect(page.locator("#bpmWord")).toHaveText("count-in");
  await expect(hear).toHaveText("Restart");
  await expect(page.locator("#rClock")).toHaveText(/1:5\d/, { timeout: 10000 });
});

test("End asks first", async ({ page }) => {
  await open(page, { "rudiment-coach-v1": progress() });
  await page.locator("#startBtn").click();
  await page.locator("#bEnd").click();
  await page.locator("#endNo").click();
  await expect(page.locator("#run")).toBeVisible();
  await page.locator("#bEnd").click();
  await page.locator("#endYes").click();
  await expect(page.locator("#doneTitle")).toHaveText("Session ended");
});

test("the last rating and note come back with the plan", async ({ page }) => {
  const data = progress();
  data.sessions[0].items = [{ id: 16, bpm: 62, rating: 2, top: 0, note: "taps <too> loud" }];
  await open(page, { "rudiment-coach-v1": data });
  await expect(page.locator("#plan")).toContainText("Last time: Okay · “taps <too> loud”");
});

test("the metronome counts in, then runs the step", async ({ page }) => {
  await open(page, { "rudiment-coach-v1": progress() });
  await page.locator("#startBtn").click();
  await page.locator("#bPause").click();
  await expect(page.locator("#bpmWord")).toHaveText("count-in");
  await expect(page.locator("#bpmWord")).toHaveText("BPM", { timeout: 10000 });
  await expect(page.locator("#rClock")).toHaveText(/1:5\d/, { timeout: 10000 });
  await page.locator("#bPause").click();
  await expect(page.locator("#rPaused")).toBeVisible();
});

test("every rudiment draws its music", async ({ page }) => {
  await open(page);
  await page.locator("#t-rudiments").click();
  const items = page.locator("details.ru");
  await expect(items).toHaveCount(40);
  await items.evaluateAll((all) => all.forEach((d) => (d.open = true)));
  await expect(page.locator(".notation svg")).toHaveCount(40);
});
