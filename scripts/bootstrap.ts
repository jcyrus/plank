import { parseArgs } from "node:util";
import { Client, Pool } from "pg";
import { z } from "zod";
import { requireEnv } from "./require-env";

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { email: { type: "string" }, "setup-link": { type: "boolean" } } });
  const email = z.email().safeParse(values.email?.trim().toLowerCase());
  if (!email.success) {
    console.error("Usage: pnpm plank:bootstrap --email you@example.com [--setup-link]");
    process.exit(1);
  }
  const setup = values["setup-link"];
  const origin = process.env.APP_URL && URL.canParse(process.env.APP_URL) ? new URL(process.env.APP_URL).origin : "";
  const secret = setup ? requireEnv("AUTH_SECRET") : "";
  const authUrl = setup ? requireEnv("AUTH_DATABASE_URL") : "";
  const validOrigin = origin.startsWith("https://") ||
    (origin.startsWith("http://") && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname));
  if (setup && (!validOrigin || secret.length < 32)) {
    throw new Error("Set APP_URL to an HTTPS or local address and provide the app’s AUTH_SECRET.");
  }
  const client = new Client({ connectionString: requireEnv("MIGRATION_DATABASE_URL") });
  await client.connect();
  try {
    if (setup) {
      // Do not issue a login link for an existing identity, even on repeated bootstrap.
      const { rows } = await client.query<{ user_id: string }>(`with person as (
        insert into users(email, email_verified) values ($1, true) returning id
      ) insert into instance_operators(user_id) select id from person returning user_id`, [email.data]);
      console.log("New operator created. Preparing a private setup link.");
      await setupLink(authUrl, origin, secret, email.data, rows[0]!.user_id);
      return;
    }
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
  console.log(`Instance operator access enabled for ${email.data}.
Open ${origin}/login and choose “Email me a code” with that address.
This command sends no email and does not set or change a password.
After signing in, open ${origin}/operator to manage the instance.`);
}

async function setupLink(connectionString: string, appUrl: string, secret: string, email: string, userId: string) {
  const { betterAuth } = await import("better-auth");
  const { authOptions } = await import("../src/lib/auth/options");
  const pool = new Pool({ connectionString });
  try {
    const { rowCount } = await pool.query("select 1 from users where id = $1 and email = $2", [userId, email]);
    if (!rowCount) throw new Error("The auth connection does not see the new operator.");
    let code = "";
    const auth = betterAuth(authOptions({
      pool, appUrl, secret,
      sendCode: async (recipient, otp) => {
        if (recipient === email) code = otp;
      },
    }));
    await auth.api.sendVerificationOTP({ body: { email, type: "sign-in" } });
    if (!code) throw new Error("No code issued.");
    console.log(`Private, single-use link. Expires within 10 minutes. Do not share or log it.
${appUrl}/login?next=/operator/setup#${new URLSearchParams({ email, code })}`);
  } catch {
    throw new Error("Operator created but no link issued. Check the auth configuration and sign in with email.");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error && typeof error === "object" && "code" in error && error.code === "23505"
    ? "Setup links require a new address. Existing accounts must use normal sign-in."
    : error instanceof Error ? error.message : "Bootstrap failed.");
  process.exit(1);
});
