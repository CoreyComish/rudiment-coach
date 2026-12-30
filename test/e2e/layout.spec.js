import { test, expect } from "@playwright/test";

/** iPhone screens, as a Home Screen app and with Safari's toolbars showing. */
const SCREENS = [
  [375, 560],
  [390, 664],
  [390, 763],
  [393, 793],
  [430, 873],
];
/** Rudiments in focus: a plain one, a flam, a drag, a long roll, one in bars of three. */
const UNLOCKED = [3, 4, 5, 40, 12, 34];

const measure = () => {
  const size = (selector) => {
    const r = document.querySelector(selector).getBoundingClientRect();
    return [r.width, r.height].map(Math.round).join("x");
  };
  const page = document.scrollingElement;
  const run = document.getElementById("run");
  const buttons = document.querySelector("#run .ctrls").getBoundingClientRect();
  const music = document.getElementById("rNote");
  return {
    step:
      document.getElementById("rTitle").textContent +
      " / " +
      document.getElementById("rPhase").textContent,
    noMusic: run.classList.contains("no-music"),
    tempo: size(".tempo-card"),
    music: size("#rNote"),
    musicFits: music.scrollHeight <= music.clientHeight + 1,
    scrolls: page.scrollHeight > innerHeight || run.scrollHeight > run.clientHeight,
    gap: innerHeight - buttons.bottom,
    text: parseFloat(getComputedStyle(document.getElementById("rHow")).fontSize),
  };
};

for (const [width, height] of SCREENS) {
  test(`lessons and ratings fill one ${width}x${height} screen`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height });
    const sizes = new Set();
    for (const unlocked of UNLOCKED) {
      await page.goto("/README.md");
      await page.evaluate((n) => {
        localStorage.clear();
        const state = { v: 2, unlocked: n, r: {}, sessions: 0, minutes: 0, days: [] };
        localStorage.setItem(
          "rudiment-coach-v1",
          JSON.stringify({ state: { ...state, weakHand: "L" }, sessions: [] }),
        );
      }, unlocked);
      await page.goto("/");
      await page.evaluate(() => document.fonts.ready);
      await page.locator("#startBtn").click();
      while (!(await page.locator("#done").isVisible())) {
        if (await page.locator("#rate").isVisible()) {
          expect(
            await page.evaluate(() => document.scrollingElement.scrollHeight - innerHeight),
            "rating screen scrolls",
          ).toBeLessThanOrEqual(0);
          await page.locator('#rbtns [data-r="2"]').click();
          await page.locator("#rateGo").click();
          continue;
        }
        const m = await page.evaluate(measure);
        expect.soft(m.scrolls, `${m.step}: scrolls`).toBe(false);
        expect.soft(m.gap, `${m.step}: gap below the buttons`).toBeLessThanOrEqual(24);
        expect.soft(m.text, `${m.step}: text size`).toBeGreaterThanOrEqual(15);
        if (!m.noMusic) {
          expect.soft(m.musicFits, `${m.step}: music is cut off`).toBe(true);
          sizes.add(`BPM ${m.tempo}, music ${m.music}`);
        }
        await page.locator("#bSkip").click();
      }
    }
    expect([...sizes], "BPM changer and music change size").toHaveLength(1);
  });
}
