"use client";

import { Button } from "@/components/ui/button";
import { useActionState, useState } from "react";
import { FormMessage, SubmitButton } from "@/components/common/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PendingInvitation } from "@/services/members";
import { inviteMemberAction, revokeInvitationAction } from "../actions";
import { RoleSelect } from "./role-select";

function ShareLink({ link }: { link: string }) {
  const [label, setLabel] = useState("Copy link");
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="justify-self-start"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(link);
          setLabel("Copied");
        } catch {
          setLabel("Select the link to copy manually");
        }
      }}
    >
      {label}
    </Button>
  );
}
export function InviteForm({ slug }: { slug: string }) {
  const [state, dispatch] = useActionState(inviteMemberAction.bind(null, slug), {});
  return (
    <section
      className="grid gap-3 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)"
      aria-labelledby="invite"
    >
      <h2 id="invite">Invite someone</h2>
      <form action={dispatch} className="flex flex-wrap items-end gap-2.5">
        <div className="grid min-w-56 flex-1 gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" required autoComplete="off" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="role">Role</Label>
          <RoleSelect id="role" defaultValue="member" />
        </div>
        <SubmitButton className="h-8.5">Send invitation</SubmitButton>
      </form>
      <p className="text-[12px] text-muted-foreground">
        Admins manage people and boards. Members work on tasks. Viewers can only read. Individual board roles can
        override these permissions.
      </p>
      <FormMessage state={state} />
      {state.link && (
        <div className="grid gap-1.5 pt-1">
          <Label htmlFor="link">You can also share this link. It works only for that address, and is shown once.</Label>
          <ShareLink key={state.link} link={state.link} />
          <Input
            id="link"
            readOnly
            className="font-mono text-[12px]"
            value={state.link}
            onFocus={(event) => event.target.select()}
          />
        </div>
      )}
    </section>
  );
}

export function PendingInvitations({ slug, invitations }: { slug: string; invitations: PendingInvitation[] }) {
  const [resent, resend] = useActionState(inviteMemberAction.bind(null, slug), {});
  const [state, dispatch] = useActionState(revokeInvitationAction.bind(null, slug), {});
  return (
    <section className="grid gap-2.5" aria-labelledby="pending">
      <h2 id="pending" className="px-1">
        Waiting to join
      </h2>
      <ul className="divide-y divide-border/60 rounded-2xl border border-border/80 bg-card shadow-(--card-shadow)">
        {invitations.map(({ id, email, role, expired }) => (
          <li key={id} className="flex flex-wrap items-center gap-2 px-4 py-3">
            <span className="min-w-32 flex-1 truncate font-medium">{email}</span>
            <span className="rounded-full bg-foreground/[0.06] px-2.5 py-0.5 text-[11.5px] font-medium text-muted-foreground capitalize">
              {expired ? "Expired" : role}
            </span>
            <form action={resend}>
              <input type="hidden" name="email" value={email} />
              <input type="hidden" name="role" value={role} />
              <SubmitButton variant="outline" size="sm" aria-label={`Resend invitation for ${email}`}>
                Resend
              </SubmitButton>
            </form>
            <form action={dispatch}>
              <input type="hidden" name="invitationId" value={id} />
              <SubmitButton variant="ghost" size="sm" aria-label={`Revoke invitation for ${email}`}>
                Revoke
              </SubmitButton>
            </form>
          </li>
        ))}
      </ul>
      <FormMessage state={resent} />
      {resent.link && (
        <>
          <Input readOnly aria-label="Replacement invitation link" value={resent.link} />
          <ShareLink key={resent.link} link={resent.link} />
        </>
      )}
      <FormMessage state={state} />
    </section>
  );
}
