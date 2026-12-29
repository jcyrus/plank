"use server";

import { headers } from "next/headers";
import { getAuth, removeCredential } from "@/lib/auth/server";

export async function setPassword(newPassword: string) {
  if (typeof newPassword !== "string" || newPassword.length < 15 || newPassword.length > 128) return false;
  const auth = await getAuth();
  const request = { headers: await headers() };
  const session = await auth.api.getSession(request);
  if (!session || Date.now() - session.session.createdAt.getTime() > 60 * 60 * 1000) return false;
  return (await auth.api.setPassword({ ...request, body: { newPassword } })).status;
}

export async function removePassword() {
  const auth = await getAuth();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session || Date.now() - session.session.createdAt.getTime() > 60 * 60 * 1000) return false;
  return removeCredential(session.user.id);
}
