import { defineConfig, devices } from "@playwright/test";

const port = 31947;
const database = (role: string) => `postgres://${role}:${role}@localhost:54329/plank_e2e`;

// Runs the production build; `pnpm build` first.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 1,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { actionTimeout: 10_000, baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: {
    command: `pnpm exec tsx tests/e2e/prepare.ts && pnpm exec next start -p ${port}`,
    url: `http://localhost:${port}/api/health`,
    timeout: 60_000,
    env: {
      APP_URL: `http://localhost:${port}`,
      AUTH_SECRET: "end-to-end-test-secret-end-to-end-test",
      DATABASE_URL: database("plank_app"),
      AUTH_DATABASE_URL: database("plank_auth"),
      MIGRATION_DATABASE_URL: database("plank_owner"),
      SMTP_URL: "smtp://localhost:1026",
      MAIL_FROM: "Plank <plank@localhost.test>",
    },
  },
});
