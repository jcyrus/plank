import { parseArgs } from "node:util";
import { Client } from "pg";
import { z } from "zod";
import { requireEnv } from "./require-env";

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { email: { type: "string" } } });
  const email = z.email().safeParse(values.email?.trim().toLowerCase());
  if (!email.success) {
    console.error("Usage: pnpm plank:bootstrap --email you@example.com");
    process.exit(1);
  }
  const client = new Client({ connectionString: requireEnv("MIGRATION_DATABASE_URL") });
  await client.connect();
  try {
    await client.query(
      `with person as (
         insert into users (email, email_verified) values ($1, true)
         on conflict (email) do update set updated_at = now()
         returning id
       )
       insert into instance_operators (user_id) select id from person on conflict do nothing`,
      [email.data],
    );
  } finally {
    await client.end();
  }
  console.log(`${email.data} can now sign in and create workspaces.`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
