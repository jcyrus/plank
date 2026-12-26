"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/common/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { PendingInvitation } from "@/services/members";
import { inviteMemberAction, revokeInvitationAction } from "../actions";
import { RoleSelect } from "./role-select";

export function InviteForm({ slug }: { slug: string }) {
  const [state, dispatch] = useActionState(inviteMemberAction.bind(null, slug), {});
  return (
    <section className="grid gap-3" aria-labelledby="invite">
      <h2 id="invite">Invite someone</h2>
      <form action={dispatch} className="flex flex-wrap items-end gap-2">
        <div className="grid min-w-56 flex-1 gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" required autoComplete="off" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="role">Role</Label>
          <RoleSelect id="role" defaultValue="member" />
        </div>
        <SubmitButton>Send invitation</SubmitButton>
      </form>
      <p className="text-xs text-muted-foreground">
        Admins manage people and boards. Members work on tasks. Viewers can only read.
      </p>
      <FormMessage state={state} />
      {state.link && (
        <div className="grid gap-1.5">
          <Label htmlFor="link">You can also share this link. It works only for that address, and is shown once.</Label>
          <Input id="link" readOnly value={state.link} onFocus={(event) => event.target.select()} />
        </div>
      )}
    </section>
  );
}

export function PendingInvitations({ slug, invitations }: { slug: string; invitations: PendingInvitation[] }) {
  const [state, dispatch] = useActionState(revokeInvitationAction.bind(null, slug), {});
  return (
    <section className="grid gap-2" aria-labelledby="pending">
      <h2 id="pending">Waiting to join</h2>
      <ul className="divide-y border-y">
        {invitations.map(({ id, email, role, expired }) => (
          <li key={id} className="flex items-center gap-3 py-2">
            <span className="min-w-0 flex-1 truncate">{email}</span>
            <span className="text-muted-foreground capitalize">{expired ? "Expired" : role}</span>
            <form action={dispatch}>
              <input type="hidden" name="invitationId" value={id} />
              <SubmitButton variant="ghost" size="sm" aria-label={`Revoke invitation for ${email}`}>
                Revoke
              </SubmitButton>
            </form>
          </li>
        ))}
      </ul>
      <FormMessage state={state} />
    </section>
  );
}
