"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/common/form";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";
import { safePath } from "@/lib/safe-path";

// The emailed button opens without `next`, so remember where this browser was heading.
const DESTINATION = "plank:destination";

interface Props {
  next: string;
  google: boolean;
  initialError?: string;
}

export function LoginForm({ next, google, initialError }: Props) {
  const [step, setStep] = useState<"email" | "password" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState(initialError);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // Links into this page carry the address, and in emails the code, in the fragment.
    function readLink() {
      const link = new URLSearchParams(window.location.hash.slice(1));
      const [linkEmail, linkCode] = [link.get("email"), link.get("code")];
      if (!linkEmail) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setEmail(linkEmail);
      if (!linkCode) {
        setStep(link.get("method") === "password" ? "password" : "email");
        return;
      }
      setCode(linkCode);
      setStep("code");
    }
    readLink();
    window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, []);

  async function run(task: () => Promise<string | undefined>) {
    setPending(true);
    setError(undefined);
    try {
      setError(await task());
    } catch {
      setError("Could not reach Plank. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  const sendCode = () =>
    run(async () => {
      const result = await authClient.emailOtp.sendVerificationOtp({ email: email.trim(), type: "sign-in" });
      if (result.error) return result.error.message ?? "Could not send a code. Try again.";
      localStorage.setItem(DESTINATION, next);
      setCode("");
      setStep("code");
    });

  const signIn = () =>
    run(async () => {
      const result = await authClient.signIn.emailOtp({ email: email.trim(), otp: code.replace(/\D/g, "") });
      if (result.error) {
        if (result.error.status === 429) return "Too many attempts. Try again in 15 minutes.";
        if (result.error.status === 403) return "This address has no current invitation. Ask a workspace admin for a new one.";
        return "That code is wrong or has expired. Check it, or send a new one.";
      }
      // A full load, so nothing rendered while signed out is reused.
      const destination = next === "/" ? safePath(localStorage.getItem(DESTINATION)) : next;
      localStorage.removeItem(DESTINATION);
      window.location.assign(destination);
    });

  const signInWithPassword = (password: string) =>
    run(async () => {
      const result = await authClient.signIn.email({ email: email.trim(), password });
      if (result.error) return result.error.status === 429
        ? "Too many attempts. Try again in a minute."
        : "Check your email and password, or use an email code.";
      localStorage.removeItem(DESTINATION);
      window.location.assign(next);
    });

  const signInWithPasskey = () =>
    run(async () => {
      const result = await authClient.signIn.passkey();
      if (result.error || !result.data) return "Passkey sign-in did not finish. Try again or use another method.";
      localStorage.removeItem(DESTINATION);
      window.location.assign(next);
    });

  const continueWithGoogle = () =>
    run(async () => {
      const result = await authClient.signIn.social({ provider: "google", callbackURL: next, errorCallbackURL: "/login" });
      return result.error ? "Google sign-in is unavailable. Use an email code." : undefined;
    });

  return (
    <div className="grid gap-4">
      {step !== "code" ? (
        <form className="grid gap-4" onSubmit={(event) => {
          event.preventDefault();
          if (step === "password") void signInWithPassword(String(new FormData(event.currentTarget).get("password")));
          else void sendCode();
        }}>
          <Field label="Email" htmlFor="email">
            <Input
              id="email"
              type="email"
              name="email"
              autoComplete="username"
              required
              autoFocus
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          {step === "password" && (
            <Field label="Password" htmlFor="password">
              <Input id="password" name="password" type="password" autoComplete="current-password" required />
            </Field>
          )}
          <Button type="submit" size="lg" disabled={pending}>
            {step === "password" ? "Sign in" : "Email me a code"}
          </Button>
          <Button type="button" variant="outline" disabled={pending}
            onClick={() => { setError(undefined); setStep(step === "password" ? "email" : "password"); }}>
            {step === "password" ? "Use an email code" : "Use a password"}
          </Button>
          <Button type="button" variant="outline" disabled={pending} onClick={() => void signInWithPasskey()}>
            Sign in with a passkey
          </Button>
        </form>
      ) : (
        <form className="grid gap-4" onSubmit={(event) => (event.preventDefault(), void signIn())}>
          <p className="text-muted-foreground">
            If <strong className="font-medium text-foreground">{email}</strong> has access to Plank, a code is on its way.
          </p>
          <Field label="8-digit code" htmlFor="code">
            <Input
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              autoFocus
              className="h-11 font-mono text-lg tracking-[0.22em] tabular-nums md:text-lg"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </Field>
          <Button type="submit" size="lg" disabled={pending}>
            Sign in
          </Button>
          <div className="flex justify-between">
            <Button type="button" variant="link" className="px-0" disabled={pending} onClick={() => setStep("email")}>
              Use another email
            </Button>
            <Button type="button" variant="link" className="px-0" disabled={pending} onClick={() => void sendCode()}>
              Send a new code
            </Button>
          </div>
        </form>
      )}
      <p role="alert" className="text-destructive empty:hidden">
        {error}
      </p>
      {google && step !== "code" && (
        <>
          <div className="flex items-center gap-3 text-[11.5px] text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            <span>or</span>
            <span className="h-px flex-1 bg-border" />
          </div>
          <Button type="button" variant="outline" size="lg" disabled={pending} onClick={() => void continueWithGoogle()}>
            Continue with Google
          </Button>
        </>
      )}
    </div>
  );
}
