import { createTenantDb } from "@/lib/db/context";
import { createPasswordMember } from "@/services/members";
import { betterAuth } from "better-auth";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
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
    google: { clientId: "client", clientSecret: "secret" },
    sendCode: async (email, code) => void sent.push({ email, code }),
  }),
);
let ip = 0;

function post(path: string, body: unknown, from?: string): Promise<Response> {
  return auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        "x-forwarded-for": from ?? `10.0.0.${(ip = (ip % 250) + 1)}`,
      },
      body: JSON.stringify(body),
    }),
  );
}
const requestCode = (email: string, from?: string) =>
  post("/email-otp/send-verification-otp", { email, type: "sign-in" }, from);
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

  it("does not let one client lock another out, or cancel their code", async () => {
    await invite("x@example.test", "1 day");
    await requestCode("boss@example.test", "10.1.0.1");
    for (let i = 0; i < 5; i++) expect((await requestCode("boss@example.test", "10.6.6.6")).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await requestCode("BOSS@example.test", "10.6.6.6")).status).toBe(429);
    expect((await requestCode("boss@example.test", "10.1.0.1")).status).toBe(200);
    expect(new Set(sent.map((s) => s.code)).size).toBe(1);
    expect((await signIn("boss@example.test", sent[0]!.code)).status).toBe(200);
  });

  it("does not reset failed guesses when a code is re-sent", async () => {
    await invite("x@example.test", "1 day");
    await requestCode("boss@example.test");
    const { code } = sent[0]!;
    const wrong = code === "00000000" ? "11111111" : "00000000";
    for (let i = 0; i < 2; i++) await signIn("boss@example.test", wrong);
    await requestCode("boss@example.test");
    expect(sent[1]!.code).toBe(code);
    await signIn("boss@example.test", wrong);
    expect((await signIn("boss@example.test", code)).ok).toBe(false);
  });

  it("caps the codes sent to one address across all clients", async () => {
    for (let i = 0; i < 30; i++) expect((await requestCode("boss@example.test")).status).toBe(200);
    expect((await requestCode("boss@example.test")).status).toBe(429);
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

describe("Google", () => {
  /** Runs the real redirect and callback, with only Google's token endpoint replaced. */
  async function google(email: string, verified: boolean): Promise<{ location: string; signedIn: boolean }> {
    const start = await post("/sign-in/social", { provider: "google", callbackURL: "/", errorCallbackURL: "/login" });
    const url = new URL(((await start.json()) as { url: string }).url);
    const cookie = start.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const nonce = url.searchParams.get("nonce") ?? undefined;
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: "https://accounts.google.com", aud: "client", sub: `google-${email}`, iat: now, exp: now + 600, nonce };
    const idToken = `${part({ alg: "RS256" })}.${part({ ...claims, email, email_verified: verified, name: "Gina" })}.c2ln`;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      expect(String(input instanceof Request ? input.url : input)).toBe("https://oauth2.googleapis.com/token");
      return Response.json({ access_token: "access-secret", id_token: idToken, token_type: "Bearer", expires_in: 600 });
    });
    try {
      const query = new URLSearchParams({ code: "abc", state: url.searchParams.get("state")! });
      const response = await auth.handler(
        new Request(`http://localhost:3000/api/auth/callback/google?${query}`, {
          headers: { cookie, "x-forwarded-for": "10.2.0.1" },
        }),
      );
      return {
        location: response.headers.get("location") ?? "",
        signedIn: response.headers.getSetCookie().some((c) => /session_token=[^;]+/.test(c)),
      };
    } finally {
      vi.unstubAllGlobals();
    }
  }
  const users = async () => (await owner.query("select email, name, image from users order by email")).rows;

  it("registers an invited, verified account without storing its tokens", async () => {
    await invite("new@example.test", "1 day");
    expect(await google("new@example.test", true)).toEqual({ location: "/", signedIn: true });
    expect(await users()).toContainEqual({ email: "new@example.test", name: "Gina", image: null });
    const { rows } = await owner.query("select access_token, refresh_token, id_token from accounts");
    expect(rows).toEqual([{ access_token: null, refresh_token: null, id_token: null }]);
  });

  it("links a verified account to the existing user", async () => {
    await invite("x@example.test", "1 day");
    expect((await google("boss@example.test", true)).signedIn).toBe(true);
    expect(await users()).toHaveLength(1);
  });

  it.each([
    ["uninvited", "stranger@example.test", true],
    ["unverified but invited", "new@example.test", false],
    ["unverified, matching an existing user", "boss@example.test", false],
  ])("refuses an account that is %s", async (_, email, verified) => {
    await invite("new@example.test", "1 day");
    const result = await google(email, verified);
    expect(result.signedIn).toBe(false);
    expect(result.location).toContain("/login?error=");
    expect(await users()).toHaveLength(1);
    expect((await owner.query("select 1 from accounts")).rowCount).toBe(0);
  });

  it("names the missing invitation, which the login page explains", async () => {
    expect((await google("stranger@example.test", true)).location).toContain("error=INVITATION_REQUIRED");
  });
});

it("hashes rate-limited addresses", async () => {
  await requestCode("boss@example.test");
  const { rows } = await owner.query<{ key: string }>("select key from rate_limits where key like 'code:%'");
  expect(rows).toHaveLength(2);
  expect(rows.map((r) => r.key)).toContain(`code:${hashToken("boss@example.test")}`);
  expect(JSON.stringify(rows)).not.toContain("boss");
});

describe("password members", () => {
  it("requires an operator who administers the workspace and never replaces an existing password", async () => {
    await invite("new@example.test", "1 day");
    const app = createPool("app");
    try {
      const { rows: [boss] } = await owner.query("select id from users");
      await owner.query("insert into memberships (workspace_id, user_id, role) select id, $1, 'admin' from workspaces", [boss.id]);
      const tenant = createTenantDb(app);
      const create = () => tenant.withWorkspace(boss.id, "acme", ctx =>
        createPasswordMember(ctx, { email: "new@example.test", role: "viewer" }));
      await expect(create()).rejects.toThrow(/operators/);
      await owner.query("insert into instance_operators (user_id) values ($1)", [boss.id]);
      const password = await create();
      await expect(create()).rejects.toThrow(/already exists/);
      const { rows } = await owner.query(`select users.name, memberships.role, accounts.password from users
        join memberships on memberships.user_id = users.id join accounts on accounts.user_id = users.id`);
      expect(rows).toEqual([{ name: "new", role: "viewer", password: expect.any(String) }]);
      expect(rows[0].password).not.toBe(password);
      expect((await owner.query("select 1 from invitations")).rowCount).toBe(0);
      const email = "new@example.test";
      expect((await post("/sign-in/email", { email, password: "wrong" })).ok).toBe(false);
      expect((await post("/sign-in/email", { email, password })).ok).toBe(true);
      expect(sent).toEqual([]);
    } finally {
      await app.end();
    }
  });
});
