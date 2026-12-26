import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, escapeIdentifier, escapeLiteral } from "pg";

/** Creates the login role named in `url`, or updates its password. */
async function ensureRole(client: Client, url: string, expectedRole: string): Promise<void> {
  const { username, password } = new URL(url);
  const role = decodeURIComponent(username);
  const secret = decodeURIComponent(password);
  if (role !== expectedRole) throw new Error(`Expected the connection URL to use role ${expectedRole}, got "${role}".`);
  if (!secret) throw new Error(`The connection URL for ${expectedRole} needs a password.`);

  const { rowCount } = await client.query("select 1 from pg_roles where rolname = $1", [role]);
  // New roles default to NOSUPERUSER and NOBYPASSRLS; the app verifies this when it connects.
  await client.query(
    `${rowCount ? "alter" : "create"} role ${escapeIdentifier(role)} with login password ${escapeLiteral(secret)}`,
  );
}

export async function migrateDatabase(urls: Record<"owner" | "app" | "auth" | "worker", string>): Promise<void> {
  const client = new Client({ connectionString: urls.owner });
  await client.connect();
  try {
    await ensureRole(client, urls.app, "plank_app");
    await ensureRole(client, urls.auth, "plank_auth");
    await ensureRole(client, urls.worker, "plank_worker");
    await migrate(drizzle(client), { migrationsFolder: path.resolve("drizzle") });
  } finally {
    await client.end();
  }
}
