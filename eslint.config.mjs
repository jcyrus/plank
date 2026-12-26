import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // eslint-plugin-react's version detection calls an API ESLint 10 removed.
    settings: { react: { version: "19.3" } },
  },
  {
    // Product code reaches the database only through tenant.ts, which sets the RLS context.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/db/**", "src/lib/auth/{server,options}.ts", "src/instrumentation.ts", "src/lib/maintenance.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "pg", message: "Use withUser or withWorkspace from @/lib/db/tenant." }],
          patterns: [
            {
              group: ["**/db/pool", "**/db/context", "drizzle-orm/node-postgres"],
              message: "Use withUser or withWorkspace from @/lib/db/tenant.",
            },
          ],
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "playwright-report/**", "test-results/**"]),
]);

export default eslintConfig;
