import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getAuth } from "./server";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
}

export const getUser = cache(async (): Promise<CurrentUser | null> => {
  const auth = await getAuth();
  const session = await auth.api.getSession({ headers: await headers() });
  return session && { id: session.user.id, name: session.user.name, email: session.user.email };
});

/** The signed-in user, or a redirect: to sign in, or to add a name on first visit. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getUser();
  if (!user) redirect("/login");
  if (!user.name) redirect("/welcome");
  return user;
}
