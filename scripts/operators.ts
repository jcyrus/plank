import { parseArgs } from "node:util";
import { Client } from "pg";
import { z } from "zod";
import { requireEnv } from "./require-env";

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { email: { type: "string" } } });
  const [command] = positionals;
  const email = z.email().safeParse(values.email?.trim().toLowerCase());
  if (positionals.length !== 1 || !(command === "list" && !values.email ||
    (command === "revoke" || command === "signout") && email.success)) {
    throw new Error("Usage: pnpm plank:operators list | revoke --email address | signout --email address");
  }
  const client = new Client({ connectionString: requireEnv("MIGRATION_DATABASE_URL") });
  await client.connect();
  try {
    await client.query("begin");
    if (command !== "list") await client.query("lock table instance_operators in share row exclusive mode");
    const { rows } = await client.query<{ id: string; email: string }>(
      "select u.id, u.email from users u join instance_operators o on o.user_id = u.id order by email",
    );
    if (command === "list") {
      console.log(rows.map(row => row.email).join("\n") || "No operators. Run pnpm plank:bootstrap to add one.");
    } else {
      const target = rows.find(row => row.email === email.data);
      if (!target) throw new Error("No operator with that email address.");
      if (command === "revoke") {
        if (rows.length < 2) throw new Error("Cannot revoke the last operator. Bootstrap another trusted address first.");
        await client.query("delete from instance_operators where user_id = $1", [target.id]);
      } else {
        await client.query("delete from sessions where user_id = $1", [target.id]);
        await client.query("insert into operator_events(target_id, action) values ($1, 'signout')", [target.id]);
      }
    }
    await client.query("commit");
    if (command !== "list") console.log(command === "revoke" ? "Operator access revoked and sessions ended." : "Browser sessions ended.");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Operator command failed.");
  process.exitCode = 1;
});
