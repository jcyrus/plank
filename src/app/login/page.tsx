import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Gate } from "@/components/common/gate";
import { resumeAuthorization } from "@/lib/auth/assistants";
import { getUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { safePath } from "@/lib/safe-path";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

/** Sent here when an assistant's request is too wrong to send back to it. */
const REFUSED = new Set([
  "client_disabled",
  "invalid_client",
  "invalid_redirect",
  "invalid_request",
  "unauthorized_client",
  "unsupported_prompt_select_account",
  "unsupported_response_type",
]);

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const { next, error } = params;
  const destination = resumeAuthorization(params) ?? safePath(typeof next === "string" ? next : null);
  if (typeof error === "string" && REFUSED.has(error)) {
    return (
      <Gate>
        <h1>That assistant could not connect</h1>
        <p className="text-muted-foreground">
          Plank did not recognise its request. Remove Plank from your assistant, add it again, then try once more.
        </p>
      </Gate>
    );
  }
  if (await getUser()) redirect(destination);
  return (
    <Gate>
      <h1>Sign in to Plank</h1>
      <LoginForm
        next={destination}
        google={Boolean(env().GOOGLE_CLIENT_ID)}
        initialError={
          error === "INVITATION_REQUIRED"
            ? "That Google account has no invitation. Ask a workspace admin to invite it."
            : error
              ? "Google sign-in did not finish. Try again, or use an email code."
              : undefined
        }
      />
    </Gate>
  );
}
