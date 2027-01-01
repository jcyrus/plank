import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { PATH_HEADER } from "@/lib/path-header";
import { safePath } from "@/lib/safe-path";
import { getAuth } from "./server";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
}

export const getSession = cache(async () => {
  const auth = await getAuth();
  return auth.api.getSession({ headers: await headers() });
});

export const getUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await getSession();
  return session && { id: session.user.id, name: session.user.name, email: session.user.email };
});

/** Where to come back to, such as a task someone was sent a link to. */
async function returnQuery(): Promise<string> {
  const next = safePath((await headers()).get(PATH_HEADER));
  return next === "/" ? "" : `?${new URLSearchParams({ next })}`;
}

/** The signed-in user, or a redirect: to sign in, or to add a name on first visit. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getUser();
  if (!user) redirect(`/login${await returnQuery()}`);
  if (!user.name) redirect(`/welcome${await returnQuery()}`);
  return user;
}
