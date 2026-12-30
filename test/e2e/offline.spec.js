import { test as base, expect } from "@playwright/test";
import { appServer } from "./server.js";

/** Each test gets its own server, which it can update or take down. */
const test = base.extend({
  // eslint-disable-next-line no-empty-pattern
  site: async ({}, use) => {
    const site = {};
    const server = appServer(site);
    await new Promise((resolve) => server.listen(0, resolve));
    site.url = `http://localhost:${server.address().port}/`;
    await use(site);
    server.closeAllConnections();
    server.close();
  },
});
test.use({ serviceWorkers: "allow" });

/** Versions stored on the device; none while the page is reloading. */
const versions = (page) =>
  page
    .evaluate(async () => (await caches.keys()).map((k) => k.replace("rudiment-coach-", "")))
    .catch(() => []);
const controlled = (page) =>
  page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller);

test("opens offline once loaded", async ({ page, site }) => {
  await page.goto(site.url);
  await controlled(page);
  site.down = true;
  await page.reload();
  await expect(page.locator("#startBtn")).toBeEnabled();
  await page.locator("#startBtn").click();
  await expect(page.locator("#rNote svg")).toBeVisible();
});

test("switches to a new version on opening, but never during a session", async ({ page, site }) => {
  await page.goto(site.url);
  await controlled(page);
  const [first] = await versions(page);

  site.release = "new1";
  await page.goto(site.url);
  await expect.poll(() => versions(page)).toEqual(["new1" + first]);
  await controlled(page);

  await page.locator("#startBtn").click();
  site.release = "new2";
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration()).update();
  });
  await expect.poll(() => versions(page)).toHaveLength(2); // downloaded and waiting
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForTimeout(500);
  await expect(page.locator("#run")).toBeVisible();
  expect(await versions(page)).toHaveLength(2);
});
