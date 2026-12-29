import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { acceptInvitationAction } from "@/app/actions";
import { ActionForm } from "@/components/common/form";
import { Gate } from "@/components/common/gate";
import { SignalFlag } from "@/components/common/signal-flag";
import { SignOutButton } from "@/components/common/sign-out-button";
import { buttonVariants } from "@/components/ui/button";
import { getUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { previewInvitation } from "@/services/members";

export const metadata: Metadata = { title: "Invitation" };

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const user = await getUser();
  const invitation = await withUser(user?.id ?? null, (db) => previewInvitation(db, token));

  if (!invitation) {
    return (
      <Gate>
        <h1>This invitation is not valid</h1>
        <p className="text-muted-foreground">
          It may have expired, been replaced or already been used. If you have joined, go to your workspaces. Otherwise ask
          a workspace admin for a new one.
        </p>
        <Link href="/" className={buttonVariants({ variant: "outline", className: "justify-self-start" })}>
          Go to Plank
        </Link>
      </Gate>
    );
  }

  const here = `/invite/${encodeURIComponent(token)}`;
  const matches = user?.email === invitation.email;
  if (matches && !user.name) redirect(`/welcome?${new URLSearchParams({ next: here })}`);

  return (
    <Gate>
      <div className="flex items-center gap-3">
        <SignalFlag slug={invitation.workspaceSlug} accent={invitation.accent} className="size-9" />
        <h1>Join {invitation.boardName ?? invitation.workspaceName}</h1>
      </div>
      {matches ? (
        <>
          <p className="text-muted-foreground">
            {invitation.boardName
              ? `You can manage all tasks on this board without joining the ${invitation.workspaceName} workspace.`
              : `You will join as ${invitation.role === "admin" ? "an admin" : `a ${invitation.role}`}.`}
          </p>
          <ActionForm action={acceptInvitationAction.bind(null, token)} submit={`Join ${invitation.boardName ?? invitation.workspaceName}`}>
            {null}
          </ActionForm>
        </>
      ) : user ? (
        <>
          <p className="text-muted-foreground">
            This invitation is for {invitation.email}, and you are signed in as {user.email}.
          </p>
          <SignOutButton to={here} className="justify-self-start">
            Sign out and switch account
          </SignOutButton>
        </>
      ) : (
        <>
          <p className="text-muted-foreground">Sign in as {invitation.email} to accept.</p>
          <Link
            // The address goes in the fragment, which servers never see or log.
            href={`/login?${new URLSearchParams({ next: here })}#${new URLSearchParams({ email: invitation.email })}`}
            className={buttonVariants({ className: "justify-self-start" })}
          >
            Sign in to accept
          </Link>
        </>
      )}
    </Gate>
  );
}
