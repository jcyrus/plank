import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Gate } from "@/components/common/gate";
import { getUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { safePath } from "@/lib/safe-path";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, email, error } = await searchParams;
  const destination = safePath(typeof next === "string" ? next : null);
  if (await getUser()) redirect(destination);
  return (
    <Gate>
      <h1>Sign in to Plank</h1>
      <LoginForm
        next={destination}
        initialEmail={typeof email === "string" ? email : ""}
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
