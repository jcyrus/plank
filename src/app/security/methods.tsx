"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Field, FormMessage } from "@/components/common/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";
import { removePassword, setPassword } from "./actions";

interface Props {
  hasPassword: boolean;
  passkeys: { id: string; name: string }[];
}

export function Methods({ hasPassword, passkeys }: Props) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ error?: string; success?: string }>({});

  async function run(task: () => Promise<boolean>, success: string, error: string) {
    setPending(true);
    setMessage({});
    try {
      if (await task()) {
        setMessage({ success });
        router.refresh();
      } else setMessage({ error });
    } catch {
      setMessage({ error });
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <form className="grid gap-3" action={async form => {
        const newPassword = String(form.get("newPassword"));
        await run(async () => {
          if (!hasPassword) return setPassword(newPassword);
          const result = await authClient.changePassword({
            currentPassword: String(form.get("currentPassword")), newPassword, revokeOtherSessions: true,
          });
          return !result.error;
        }, "Password saved.", hasPassword ? "Check your current password and try again." : "Sign out and sign in again to set a password.");
      }}>
        {hasPassword && <Field label="Current password" htmlFor="currentPassword">
          <Input type="password" autoComplete="current-password" id="currentPassword" name="currentPassword" required />
        </Field>}
        <Field label="New password" htmlFor="newPassword" hint="Use 15 to 128 characters.">
          <Input type="password" autoComplete="new-password" id="newPassword" name="newPassword" minLength={15} maxLength={128} required />
        </Field>
        <Button type="submit" disabled={pending}>{hasPassword ? "Change password" : "Set password"}</Button>
        {hasPassword && passkeys.length > 0 && (
          <Button type="button" variant="outline" disabled={pending} onClick={() => {
            if (window.confirm("Remove your password and keep signing in with a passkey or email code?")) {
              void run(removePassword, "Password removed.", "Sign out and sign in again to remove your password.");
            }
          }}>Remove password</Button>
        )}
      </form>
      <section className="grid gap-3 border-t pt-4">
        <h2>Passkeys</h2>
        {passkeys.map(key => (
          <div key={key.id} className="flex items-center justify-between gap-2">
            <span className="truncate">{key.name}</span>
            <Button variant="outline" size="sm" disabled={pending} onClick={() => {
              if (window.confirm("Remove this passkey?")) void run(async () =>
                !(await authClient.passkey.deletePasskey({ id: key.id })).error, "Passkey removed.", "Could not remove passkey.");
            }}>Remove</Button>
          </div>
        ))}
        <Button variant="outline" disabled={pending} onClick={() => void run(async () =>
          !(await authClient.passkey.addPasskey()).error, "Passkey added.",
          "Could not add a passkey. Sign in again and use a device that supports passkeys.")}>
          Add a passkey
        </Button>
        <p className="text-xs text-muted-foreground">You can always sign in with an email code.</p>
      </section>
      <FormMessage state={message} />
    </>
  );
}
