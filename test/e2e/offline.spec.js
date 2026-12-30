import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "allow" });

/** Versions stored on the device; none while the page is reloading. */
const versions = (page) =>
  page
    .evaluate(async () => (await caches.keys()).map((k) => k.replace("rudiment-coach-", "")))
    .catch(() => []);
const release = (context, value) =>
  context.addCookies([{ name: "release", value, url: "http://localhost:4173" }]);
const controlled = (page) =>
  page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller);

test("opens offline once loaded", async ({ page, context }) => {
  await page.goto("/");
  await controlled(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#startBtn")).toBeEnabled();
  await page.locator("#startBtn").click();
  await expect(page.locator("#rNote svg")).toBeVisible();
  await context.setOffline(false);
});

test("switches to a new version on opening, but never during a session", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await controlled(page);
  const [first] = await versions(page);

  await release(context, "new1");
  await page.goto("/");
  await expect.poll(() => versions(page)).toEqual(["new1" + first]);
  await controlled(page);

  await page.locator("#startBtn").click();
  await release(context, "new2");
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await expect.poll(() => versions(page)).toHaveLength(2); // downloaded and waiting
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForTimeout(500);
  await expect(page.locator("#run")).toBeVisible();
  expect(await versions(page)).toHaveLength(2);
});
