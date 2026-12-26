import { betterAuth } from "better-auth";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { authOptions } from "@/lib/auth/options";
import { hashToken } from "@/lib/tokens";
import { createPool } from "./database";

const owner = createPool("owner");
const pool = createPool("auth");
const sent: { email: string; code: string }[] = [];
const auth = betterAuth(
  authOptions({
    pool,
    appUrl: "http://localhost:3000",
    secret: "test-secret-test-secret-test-secret",
    sendCode: async (email, code) => void sent.push({ email, code }),
  }),
);
let ip = 0;

function post(path: string, body: unknown): Promise<Response> {
  return auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        "x-forwarded-for": `10.0.0.${(ip = (ip % 250) + 1)}`,
      },
      body: JSON.stringify(body),
    }),
  );
}
const requestCode = (email: string) => post("/email-otp/send-verification-otp", { email, type: "sign-in" });
const signIn = (email: string, otp: string, extra = {}) => post("/sign-in/email-otp", { email, otp, ...extra });

async function invite(email: string, expires: string): Promise<void> {
  await owner.query(
    `with w as (insert into workspaces (slug, name) values ('acme', 'Acme') returning id),
          u as (insert into users (email, email_verified) values ('boss@example.test', true) returning id)
     insert into invitations (workspace_id, email, role, token_hash, expires_at, invited_by)
     select w.id, $1, 'member', 'h', now() + $2::interval, u.id from w, u`,
    [email, expires],
  );
}

beforeEach(async () => {
  sent.length = 0;
  await owner.query("truncate workspaces, users, rate_limits, verifications cascade");
});
afterAll(() => Promise.all([owner.end(), pool.end()]));

describe("email codes", () => {
  it("signs in an existing user once per code", async () => {
    await invite("x@example.test", "1 day");
    expect((await requestCode("Boss@Example.test")).status).toBe(200);
    expect(sent).toEqual([{ email: "boss@example.test", code: expect.stringMatching(/^\d{8}$/) }]);
    const { code } = sent[0]!;
    const { rows } = await owner.query("select value from verifications");
    expect(rows[0].value).not.toContain(code);

    const response = await signIn("boss@example.test", code);
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect((await signIn("boss@example.test", code)).status).toBe(400);
  });

  it("answers unknown addresses identically, without emailing or creating anyone", async () => {
    await invite("x@example.test", "1 day");
    const [known, unknown] = [await requestCode("boss@example.test"), await requestCode("stranger@example.test")];
    expect(unknown.status).toBe(known.status);
    expect(await unknown.json()).toEqual(await known.json());
    expect(sent.map((s) => s.email)).toEqual(["boss@example.test"]);
    expect((await owner.query("select 1 from users")).rowCount).toBe(1);
  });

  it("stops after three wrong guesses", async () => {
    await invite("x@example.test", "1 day");
    await requestCode("boss@example.test");
    const { code } = sent[0]!;
    const wrong = code === "00000000" ? "11111111" : "00000000";
    for (let i = 0; i < 3; i++) expect((await signIn("boss@example.test", wrong)).ok).toBe(false);
    expect((await signIn("boss@example.test", code)).ok).toBe(false);
  });

  it("limits codes per address across IP addresses", async () => {
    for (let i = 0; i < 5; i++) expect((await requestCode("boss@example.test")).status).toBe(200);
    expect((await requestCode("BOSS@example.test")).status).toBe(429);
    expect((await requestCode("other@example.test")).status).toBe(200);
  });

  it("refuses other code types", async () => {
    expect((await post("/email-otp/send-verification-otp", { email: "a@b.test", type: "forget-password" })).status).toBe(400);
  });
});

describe("invite-only registration", () => {
  it("creates an account for an invited address, ignoring client-supplied privileges", async () => {
    await invite("new@example.test", "1 day");
    await requestCode("new@example.test");
    const response = await signIn("new@example.test", sent[0]!.code, { image: "https://tracker.test/x.png", emailVerified: false });
    expect(response.status).toBe(200);
    const { rows } = await owner.query("select email_verified, image from users where email = 'new@example.test'");
    expect(rows).toEqual([{ email_verified: true, image: null }]);
  });

  it("refuses registration if the invitation lapses before the code is used", async () => {
    await invite("new@example.test", "1 day");
    await requestCode("new@example.test");
    await owner.query("update invitations set expires_at = now() - interval '1 second'");
    expect((await signIn("new@example.test", sent[0]!.code)).status).toBe(403);
    expect((await owner.query("select 1 from users where email = 'new@example.test'")).rowCount).toBe(0);
  });

  it("refuses unverified or uninvited provider accounts and stores no provider tokens", async () => {
    await invite("new@example.test", "1 day");
    const { internalAdapter } = await auth.$context;
    const create = (email: string, emailVerified: boolean) => internalAdapter.createUser({ email, emailVerified, name: "N" }, { method: "oauth", oauth: { providerId: "google", profile: {} } });
    await expect(create("new@example.test", false)).rejects.toThrow("invitation");
    await expect(create("stranger@example.test", true)).rejects.toThrow("invitation");
    const created = await create("new@example.test", true);
    await internalAdapter.createAccount({ userId: created.id, providerId: "google", accountId: "1", accessToken: "secret", idToken: "secret" });
    const { rows } = await owner.query("select access_token, id_token from accounts");
    expect(rows).toEqual([{ access_token: null, id_token: null }]);
  });
});

it("hashes rate-limited addresses", async () => {
  await requestCode("boss@example.test");
  const { rows } = await owner.query<{ key: string }>("select key from rate_limits where key like 'code:%'");
  expect(rows).toEqual([{ key: `code:${hashToken("boss@example.test")}` }]);
});
