import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/server-only.ts"),
    },
  },
  test: {
    include: ["tests/{unit,integration}/**/*.test.{ts,tsx}"],
    globalSetup: ["tests/integration/global-setup.ts"],
    // Integration files share one database.
    fileParallelism: false,
  },
});
