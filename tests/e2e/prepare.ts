import { Client } from "pg";
import { migrateDatabase } from "../../src/lib/db/migrate";

export const OPERATOR = "operator@plank.test";
const url = (role: string, name = "plank_e2e") => `postgres://${role}:${role}@localhost:54329/${name}`;

async function run(connectionString: string, ...statements: string[]): Promise<void> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  await run(
    url("plank_owner", "plank"),
    "drop database if exists plank_e2e with (force)",
    "create database plank_e2e",
  );
  await migrateDatabase({
    owner: url("plank_owner"),
    app: url("plank_app"),
    auth: url("plank_auth"),
    worker: url("plank_worker"),
  });
  await run(
    url("plank_owner"),
    `with person as (insert into users (email, email_verified) values ('${OPERATOR}', true) returning id)
     insert into instance_operators (user_id) select id from person`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
