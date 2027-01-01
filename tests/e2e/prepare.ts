import { Client } from "pg";
import { migrateDatabase } from "../../src/lib/db/migrate";
import { DATABASE, OPERATOR } from "./slot";

const url = (role: string, name = DATABASE) => `postgres://${role}:${role}@localhost:54329/${name}`;

async function run(connectionString: string, ...statements: string[]): Promise<void> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}

async function prepare(): Promise<void> {
  await run(
    url("plank_owner", "plank"),
    `drop database if exists ${DATABASE} with (force)`,
    `create database ${DATABASE}`,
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

/** One at a time: the database roles belong to the whole server, which every slot shares. */
async function main(): Promise<void> {
  const turn = new Client({ connectionString: url("plank_owner", "plank") });
  await turn.connect();
  try {
    await turn.query("select pg_advisory_lock(hashtext('plank_e2e'))");
    await prepare();
  } finally {
    await turn.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
