"use client";

import { Button } from "@/components/ui/button";
import { useActionState, useState } from "react";
import { FormMessage, SubmitButton } from "@/components/common/form";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { BoardSummary } from "@/services/boards";
import { Label } from "@/components/ui/label";
import type { ActionState } from "@/lib/action";
import type { PendingInvitation } from "@/services/members";
import { createPasswordMemberAction, removeGuestAction, inviteMemberAction, revokeInvitationAction } from "../actions";
import { RoleSelect } from "./role-select";

function ShareLink({ link, title = "Copy link" }: { link: string; title?: string }) {
  const [label, setLabel] = useState(title);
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
          setLabel("Select the text to copy manually");
        }
      }}
    >
      {label}
    </Button>
  );
}
export function PasswordMemberForm({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={event => setOpen(event.currentTarget.open)} className="rounded-2xl border bg-card p-5">
      <summary className="cursor-pointer font-medium">Add a new member with a password</summary>
      {open && <NewAccount slug={slug} />}
    </details>
  );
}

function NewAccount({ slug }: { slug: string }) {
  const [state, dispatch] = useActionState(
    (_: ActionState, form: FormData) => createPasswordMemberAction(slug, form),
    {},
  );
  return (
    <>
      <p className="mt-2 text-xs text-muted-foreground">
        Confirm the address first. This marks it verified and grants immediate access. No email is sent.
      </p>
      <form action={dispatch} className="my-3 flex flex-wrap items-end gap-3">
        <div className="grid flex-1 gap-1.5">
          <Label htmlFor="member-email">Email</Label>
          <Input id="member-email" name="email" type="email" required autoComplete="off" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="member-name">Name (optional)</Label>
          <Input id="member-name" name="name" maxLength={100} autoComplete="off" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="member-role">Role</Label>
          <RoleSelect id="member-role" defaultValue="member" />
        </div>
        <SubmitButton>Create account</SubmitButton>
      </form>
      <FormMessage state={state} />
      {state.credentials && (
        <div className="mt-2 grid gap-2">
          <pre className="whitespace-pre-wrap break-all text-xs">{state.credentials}</pre>
          <ShareLink key={state.credentials} link={state.credentials} title="Copy sign-in details" />
        </div>
      )}
    </>
  );
}

export function InviteForm({ slug, boardId, boards }: { slug: string; boardId?: string; boards?: BoardSummary[] }) {
  const [destination, setDestination] = useState("");
  const target = boardId || destination;
  const [state, dispatch] = useActionState(inviteMemberAction.bind(null, slug), {});
  return (
    <section
      className="grid gap-3 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)"
      aria-labelledby="invite"
    >
      <h2 id="invite">{boardId ? "Invite a guest" : "Invite someone"}</h2>
      <form action={dispatch} className="flex flex-wrap items-end gap-2.5">
        <div className="grid min-w-56 flex-1 gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" required autoComplete="off" />
        </div>
        {!!boards?.length && (
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="destination">Invite to</Label>
            <NativeSelect id="destination" className="max-w-52" value={destination} onChange={event => setDestination(event.target.value)}>
              <NativeSelectOption value="">Workspace</NativeSelectOption>
              <optgroup label="Board guest">
                {boards.map(board => <NativeSelectOption key={board.id} value={board.id}>{board.name} · {board.key}</NativeSelectOption>)}
              </optgroup>
            </NativeSelect>
          </div>
        )}
        {target ? <>
          <input type="hidden" name="boardId" value={target} />
          <input type="hidden" name="role" value="member" />
        </> : <div className="grid gap-1.5">
          <Label htmlFor="role">Role</Label>
          <RoleSelect id="role" defaultValue="member" />
        </div>}
        <SubmitButton className="h-8.5">Send invitation</SubmitButton>
      </form>
      <p className="text-[12px] text-muted-foreground">
        {target
          ? "Guests can manage all tasks on this board without joining the workspace."
          : "Admins manage people and boards. Members work on tasks. Viewers can only read. Individual board roles can override these permissions."}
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
        {invitations.map(({ id, email, role, expired, boardId, boardName }) => (
          <li key={id} className="flex flex-wrap items-center gap-2 px-4 py-3">
            <span className="min-w-32 flex-1 truncate font-medium">{email}</span>
            <span className="max-w-full truncate text-xs text-muted-foreground">{boardName ? `Guest · ${boardName}` : `Workspace · ${role}`}</span>
            <span className="rounded-full bg-foreground/[0.06] px-2.5 py-0.5 text-[11.5px] font-medium text-muted-foreground capitalize">
              {expired ? "Expired" : "Pending"}
            </span>
            <form action={resend}>
              {boardId && <input type="hidden" name="boardId" value={boardId} />}
              <input type="hidden" name="email" value={email} />
              <input type="hidden" name="role" value={role} />
              <SubmitButton variant="outline" size="sm" aria-label={`Resend invitation for ${email}${boardName ? ` on ${boardName}` : ""}`}>
                Resend
              </SubmitButton>
            </form>
            <form action={dispatch}>
              <input type="hidden" name="invitationId" value={id} />
              <SubmitButton variant="ghost" size="sm" aria-label={`Revoke invitation for ${email}${boardName ? ` on ${boardName}` : ""}`}>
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

export function Guests({ slug, boardId, guests }: {
  slug: string;
  boardId: string;
  guests: { id: string; name: string; email: string }[];
}) {
  const [state, remove] = useActionState(removeGuestAction.bind(null, slug), {});
  return (
    <section className="grid gap-3 rounded-2xl border bg-card p-5">
      <h2>Guests · {guests.length}</h2>
      {guests.map(({ id, name, email }) => (
        <form key={id} action={remove} className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            if (!window.confirm(`Remove ${email} from this board and clear their assignments and notifications?`))
              event.preventDefault();
          }}>
          <input type="hidden" name="boardId" value={boardId} />
          <input type="hidden" name="userId" value={id} />
          <span className="min-w-0 flex-1 truncate">{name} · {email}</span>
          <SubmitButton size="sm" variant="outline" aria-label={`Remove guest ${email}`}>Remove</SubmitButton>
        </form>
      ))}
      <FormMessage state={state} />
    </section>
  );
}
