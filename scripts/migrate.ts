import { migrateDatabase } from "../src/lib/db/migrate";
import { requireEnv } from "./require-env";

async function main(): Promise<void> {
  await migrateDatabase({
    owner: requireEnv("MIGRATION_DATABASE_URL"),
    app: requireEnv("DATABASE_URL"),
    auth: requireEnv("AUTH_DATABASE_URL"),
    worker: requireEnv("WORKER_DATABASE_URL"),
  });
  console.log("Database is up to date.");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
