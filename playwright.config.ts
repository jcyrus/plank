import { defineConfig, devices } from "@playwright/test";
import { DATABASE, MODEL_PORT as modelPort, PORT as port } from "./tests/e2e/slot";

const database = (role: string) => `postgres://${role}:${role}@localhost:54329/${DATABASE}`;

// Runs the production build; `pnpm build` first.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 1,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { actionTimeout: 10_000, baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: [
    { command: "pnpm exec tsx tests/e2e/fake-model.ts", url: `http://localhost:${modelPort}/`, env: { PORT: String(modelPort) } },
    {
      command: `pnpm exec tsx tests/e2e/prepare.ts && pnpm exec next start -p ${port}`,
      url: `http://localhost:${port}/api/health`,
      timeout: 60_000,
      env: {
        APP_URL: `http://localhost:${port}`,
        AUTH_SECRET: "end-to-end-test-secret-end-to-end-test",
        DATABASE_URL: database("plank_app"),
        AUTH_DATABASE_URL: database("plank_auth"),
        WORKER_DATABASE_URL: database("plank_worker"),
        MIGRATION_DATABASE_URL: database("plank_owner"),
        // Empty, so that a real key in .env.local is never used.
        RESEND_API_KEY: "",
        SMTP_URL: "smtp://localhost:1026",
        MAIL_FROM: "Plank <plank@localhost.test>",
        CRON_SECRET: "end-to-end-cron-secret",
        S3_ENDPOINT: "http://localhost:54330",
        S3_BUCKET: "plank",
        S3_ACCESS_KEY_ID: "plank",
        S3_SECRET_ACCESS_KEY: "plank-local-storage",
        MAX_UPLOAD_MB: "1",
        AI_PROVIDER: "openai",
        AI_API_KEY: "not-a-real-key",
        AI_MODEL: "fake-1",
        AI_BASE_URL: `http://localhost:${modelPort}/v1`,
      },
    },
  ],
});
