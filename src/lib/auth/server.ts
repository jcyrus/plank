import "server-only";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { after } from "next/server";
import { authPool, databaseReady } from "../db/pool";
import { env } from "../env";
import { sendMailLogged } from "../mail/send";
import { signInCodeEmail } from "../mail/templates";
import { assistantsSupported } from "./assistants";
import { authOptions } from "./options";

function createAuth() {
  const { APP_URL, AUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, CLIENT_IP_HEADER } = env();
  return betterAuth(
    authOptions({
      pool: authPool(),
      appUrl: APP_URL,
      secret: AUTH_SECRET,
      google:
        GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
          ? { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET }
          : undefined,
      clientIpHeader: CLIENT_IP_HEADER,
      sendCode: async (email, code) => {
        await sendMailLogged("sign-in", email, signInCodeEmail({ appUrl: APP_URL, email, code }));
      },
      // Also keeps response time the same for known and unknown addresses.
      runInBackground: (task) => after(task),
    }),
  );
}

let instance: ReturnType<typeof createAuth> | undefined;
export async function getAuth(): Promise<ReturnType<typeof createAuth>> {
  await databaseReady();
  return (instance ??= createAuth());
}

export interface RequestingAssistant {
  clientId: string;
  name: string | null;
  redirectUri: string;
}

/** The assistant asking to connect, or null unless Plank signed this request in the last few minutes. */
export async function requestingAssistant(request: URLSearchParams): Promise<RequestingAssistant | null> {
  const { APP_URL, AUTH_SECRET } = env();
  if (!assistantsSupported(APP_URL) || !(await verifyOAuthQueryParams(request.toString(), AUTH_SECRET))) return null;
  await databaseReady();
  const [clientId, redirectUri] = [request.get("client_id"), request.get("redirect_uri")];
  const { rows } = await authPool().query<{ name: string | null }>("select name from oauth_clients where client_id = $1", [clientId]);
  return clientId && redirectUri && rows[0] ? { clientId, redirectUri, name: rows[0].name } : null;
}

/** Keep a passkey available when switching away from password sign-in. */
export async function removeCredential(userId: string) {
  const result = await authPool().query(
    `delete from accounts where user_id = $1 and provider_id = 'credential'
     and exists (select 1 from passkeys where user_id = $1)`,
    [userId],
  );
  return result.rowCount === 1;
}
