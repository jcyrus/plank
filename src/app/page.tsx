import Link from "next/link";
import { redirect } from "next/navigation";
import { Gate } from "@/components/common/gate";
import { SignOutButton } from "@/components/common/sign-out-button";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { isOperator, listDestinations } from "@/services/workspaces";

export default async function HomePage() {
  const user = await requireUser();
  const { first, operator } = await withUser(user.id, async (db) => ({
    first: (await listDestinations(db, user.id))[0],
    operator: await isOperator(db),
  }));
  if (first) redirect(`/w/${first.slug}`);
  return (
    <Gate>
      <h1>{operator ? "Create your first workspace" : "You are not in a workspace"}</h1>
      <p className="text-muted-foreground">
        {operator
          ? "Each client gets a private workspace with its own boards and members."
          : `You are signed in as ${user.email}. Open the link in your invitation email, or ask a workspace admin to invite you.`}
      </p>
      <div className="flex gap-2">
        {operator && (
          <Link href="/workspaces/new" className={buttonVariants()}>
            Create workspace
          </Link>
        )}
        <SignOutButton>Sign out</SignOutButton>
      </div>
    </Gate>
  );
}
