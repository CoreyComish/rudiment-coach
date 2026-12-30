import { defineConfig } from "@playwright/test";

const PORT = 4173;

export default defineConfig({
  testDir: "test/e2e",
  fullyParallel: true,
  workers: "100%",
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 393, height: 763 },
    hasTouch: true,
    serviceWorkers: "block", // only offline.spec.js tests it
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
      },
    },
    // The app is used on iPhone, so check Safari's engine too.
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: {
    command: "node test/e2e/server.js",
    env: { PORT: String(PORT) },
    port: PORT,
  },
});
