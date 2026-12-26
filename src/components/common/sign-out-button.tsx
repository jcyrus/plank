"use client";

import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

export async function signOut(to = "/login"): Promise<void> {
  await authClient.signOut();
  window.location.assign(to);
}

export function SignOutButton({ to, ...props }: { to?: string } & ComponentProps<typeof Button>) {
  return <Button type="button" variant="outline" onClick={() => void signOut(to)} {...props} />;
}
