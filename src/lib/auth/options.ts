import type { BetterAuthOptions } from "better-auth";
import { getIP } from "@better-auth/core/utils/ip";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { passkey } from "@better-auth/passkey";
import { mcp } from "@better-auth/mcp";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { emailOTP, jwt } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";
import * as schema from "../db/schema";
import { hashToken } from "../tokens";
import { ASSISTANT_SCOPES, assistantsSupported, mcpAddress } from "./assistants";

export interface AuthDeps {
  pool: Pool;
  appUrl: string;
  secret: string;
  google?: { clientId: string; clientSecret: string };
  clientIpHeader?: string;
  sendCode: (email: string, code: string) => Promise<void>;
  runInBackground?: (task: Promise<unknown>) => void;
}

const FIFTEEN_MINUTES = 15 * 60;
// Per address and client, so a stranger cannot use up someone else's requests on their own.
const CODES_PER_EMAIL_AND_IP = 5;
// Across all clients, which bounds how much mail anyone can be sent.
const CODES_PER_EMAIL = 30;

/** The only endpoints Plank uses. Everything else the library ships is unreachable. */
export const AUTH_PATHS = new Set([
  "/email-otp/send-verification-otp",
  "/sign-in/email-otp",
  "/sign-in/social",
  "/callback/google",
  "/sign-out",
  "/sign-in/email",
  "/change-password",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/generate-authenticate-options",
  "/passkey/verify-authentication",
  "/passkey/list-user-passkeys",
  "/passkey/delete-passkey",
]);

/** Also reachable where outside assistants can connect. */
export const ASSISTANT_AUTH_PATHS = new Set([
  "/jwks",
  "/oauth2/authorize",
  "/oauth2/consent",
  "/oauth2/register",
  "/oauth2/revoke",
  "/oauth2/token",
]);

/** Lets people connect Claude, ChatGPT or Gemini by signing in to Plank. */
const assistantPlugins = (appUrl: string) => [
  // Signs access tokens. Browser sessions never need one.
  jwt({ disableSettingJwtHeader: true }),
  mcp({
    resource: mcpAddress(appUrl),
    loginPage: "/login",
    consentPage: "/connect",
    scopes: [...ASSISTANT_SCOPES],
    // Short, because a signed token cannot be taken back.
    accessTokenExpiresIn: FIFTEEN_MINUTES,
    grantTypes: ["authorization_code", "refresh_token"],
    // Assistants introduce themselves, as nobody has arranged it with them. It gives them no access.
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    // Gemini CLI returns to this computer without saying that it is an app rather than a website.
    clientRegistrationDefaultApplicationType: "infer",
    // Everyone using a hosted assistant may arrive from the same few addresses.
    rateLimit: { token: { window: 60, max: 300 }, register: { window: 60, max: 20 } },
  }),
  cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
];

const NO_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

export function authOptions(deps: AuthDeps) {
  const { pool } = deps;

  async function registrationAllowed(email: string): Promise<boolean> {
    const { rows } = await pool.query<{ allowed: boolean }>("select app.registration_allowed($1) as allowed", [email]);
    return rows[0]?.allowed ?? false;
  }
  async function canSignIn(email: string): Promise<boolean> {
    const { rowCount } = await pool.query("select 1 from users where email = $1", [email]);
    return Boolean(rowCount) || registrationAllowed(email);
  }

  /** Counts a request in a fixed 15-minute window. */
  async function withinLimit(key: string, max: number): Promise<boolean> {
    const { rows } = await pool.query<{ count: number }>(
      `insert into rate_limits as r (key, count, last_request) values ($1, 1, $2)
       on conflict (key) do update set
         count = case when r.last_request <= $3 then 1 else r.count + 1 end,
         last_request = case when r.last_request <= $3 then $2 else r.last_request end
       returning count`,
      [`code:${hashToken(key)}`, Date.now(), Date.now() - FIFTEEN_MINUTES * 1000],
    );
    return (rows[0]?.count ?? 0) <= max;
  }
  async function codeRequestAllowed(email: string, ip: string): Promise<boolean> {
    // Refused requests never reach the shared count.
    return (await withinLimit(`${email} ${ip}`, CODES_PER_EMAIL_AND_IP)) && withinLimit(email, CODES_PER_EMAIL);
  }

  return {
    appName: "Plank",
    baseURL: deps.appUrl,
    secret: deps.secret,
    telemetry: { enabled: false },
    onAPIError: { errorURL: `${deps.appUrl}/login` },
    database: drizzleAdapter(drizzle(pool, { schema }), {
      provider: "pg",
      schema: {
        user: schema.users,
        session: schema.sessions,
        account: schema.accounts,
        passkey: schema.passkeys,
        verification: schema.verifications,
        rateLimit: schema.rateLimits,
        jwks: schema.jwks,
        oauthClient: schema.oauthClients,
        oauthResource: schema.oauthResources,
        oauthClientResource: schema.oauthClientResources,
        oauthRefreshToken: schema.oauthRefreshTokens,
        oauthAccessToken: schema.oauthAccessTokens,
        oauthConsent: schema.oauthConsents,
        oauthClientAssertion: schema.oauthClientAssertions,
      },
    }),
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 15 },
    advanced: {
      database: { generateId: "uuid" },
      ipAddress: { ipAddressHeaders: [deps.clientIpHeader ?? "x-forwarded-for"] },
      ...(deps.runInBackground && { backgroundTasks: { handler: deps.runInBackground } }),
    },
    session: {
      // Server components cannot extend the cookie, so sessions have a fixed length.
      expiresIn: 60 * 60 * 24 * 30,
      disableSessionRefresh: true,
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        // Also sets how long rows are kept, which withinLimit relies on.
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-in/email-otp": { window: FIFTEEN_MINUTES, max: 50 },
        "/email-otp/send-verification-otp": { window: 60, max: 10 },
      },
    },
    ...(deps.google && { socialProviders: { google: { ...deps.google, prompt: "select_account" as const } } }),
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        // Registration and other login methods never qualify as passkey authentication.
        const session = ctx.context.newSession?.session;
        if (ctx.path === "/passkey/verify-authentication" && session) {
          await pool.query("update sessions set passkey_verified = true where id = $1", [session.id]);
        }
      }),
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/email-otp/send-verification-otp") return;
        const { email, type } = (ctx.body ?? {}) as { email?: unknown; type?: unknown };
        if (typeof email !== "string" || type !== "sign-in") throw new APIError("BAD_REQUEST");
        // Same answer whether or not the address has an account.
        const ip = (ctx.request && getIP(ctx.request, ctx.context.options)) ?? "unknown";
        if (!(await codeRequestAllowed(email.toLowerCase(), ip))) {
          throw new APIError("TOO_MANY_REQUESTS", { message: "Too many codes requested. Try again in 15 minutes." });
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!user.emailVerified || !(await registrationAllowed(user.email))) {
              throw new APIError("FORBIDDEN", { code: "INVITATION_REQUIRED", message: "An invitation is required" });
            }
            return { data: { ...user, name: user.name.slice(0, 100), image: null } };
          },
        },
      },
      // Plank only needs to know who signed in, so provider tokens are never stored.
      account: {
        create: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) },
        update: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) },
      },
    },
    plugins: [
      passkey({
        rpName: "Plank",
        rpID: new URL(deps.appUrl).hostname,
        origin: new URL(deps.appUrl).origin,
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
      }),
      emailOTP({
        otpLength: 8,
        expiresIn: 600,
        allowedAttempts: 3,
        // Asking again re-sends the live code with its attempt count, so nobody can cancel a code
        // someone else is about to type. Re-sending needs reversible storage, keyed by AUTH_SECRET.
        resendStrategy: "reuse",
        storeOTP: "encrypted",
        sendVerificationOTP: async ({ email, otp }) => {
          // Uninvited addresses get the normal response but no email.
          if (await canSignIn(email)) await deps.sendCode(email, otp);
        },
      }),
      ...(assistantsSupported(deps.appUrl) ? assistantPlugins(deps.appUrl) : []),
    ],
  } satisfies BetterAuthOptions;
}
