import { FingerprintIcon } from "lucide-react";
import { sql } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SignOutButton } from "@/components/common/sign-out-button";
import { getSession, requireUser } from "@/lib/auth/session";
import { type Tx, withUser } from "@/lib/db/tenant";
import { isOperator } from "@/services/workspaces";

export async function readDirectory<T>(read: (db: Tx, sid: string, userId: string) => Promise<T>) {
  const user = await requireUser();
  const sid = (await getSession())?.session.id;
  if (!sid) notFound();
  const result = await withUser(user.id, async db => {
    if (!(await isOperator(db))) return null;
    const access = await db.execute<{ ok: boolean }>(sql`select app.can_manage_people(${sid}) as ok`);
    return access.rows[0]?.ok ? { locked: false as const, data: await read(db, sid, user.id) } : { locked: true as const };
  });
  if (!result) notFound();
  return result;
}

export function PasskeyGate({ directory }: { directory: "people" | "workspaces" | "activity" }) {
  return (
    <section className="mx-auto mt-4 grid w-full max-w-md justify-items-center gap-4 rounded-2xl border bg-card p-7 text-center shadow-(--card-shadow)">
      <FingerprintIcon className="size-11 text-primary-text" aria-hidden strokeWidth={1.5} />
      <h2>Sign in with a passkey to continue</h2>
      <p>A passkey sign-in unlocks account management, workspace settings and the activity log for 10 minutes.</p>
      <p>First time? <Link className="text-primary-text underline" href="/security">Add a passkey</Link> before signing out.</p>
      <SignOutButton variant="default" to={`/login?next=/operator/${directory}`}>Sign out to use a passkey</SignOutButton>
    </section>
  );
}
