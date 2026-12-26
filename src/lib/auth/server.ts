import "server-only";
import { betterAuth } from "better-auth";
import { after } from "next/server";
import { authPool, databaseReady } from "../db/pool";
import { env } from "../env";
import { sendMailLogged } from "../mail/send";
import { signInCodeEmail } from "../mail/templates";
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
