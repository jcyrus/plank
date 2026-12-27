"use client";

import { startTransition, useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/common/form";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { Member } from "@/services/members";
import { changeRoleAction, removeMemberAction } from "../actions";
import { RoleSelect } from "./role-select";

interface Props {
  slug: string;
  member: Member;
  isSelf: boolean;
  canManage: boolean;
}

export function MemberRow({ slug, member, isSelf, canManage }: Props) {
  const [roleState, changeRole, changing] = useActionState(changeRoleAction.bind(null, slug), {});
  const [removeState, remove] = useActionState(removeMemberAction.bind(null, slug), {});
  const name = member.name || member.email;

  function submitRole(role: string) {
    const form = new FormData();
    form.set("userId", member.id);
    form.set("role", role);
    startTransition(() => changeRole(form));
  }

  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase())
    .join("");

  return (
    <li className="grid gap-1 px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-full bg-column text-[11.5px] font-semibold text-foreground"
        >
          {initials}
        </span>
        <div className="min-w-40 flex-1">
          <p className="truncate text-[13.5px] font-medium">
            {name}
            {isSelf && <span className="font-normal text-muted-foreground"> (you)</span>}
          </p>
          {member.name && <p className="truncate text-[12px] text-muted-foreground">{member.email}</p>}
        </div>
        {canManage ? (
          <>
            <RoleSelect
              // Remounts after each attempt, so a refused change snaps back to the saved role.
              key={`${member.role}-${changing}`}
              size="sm"
              aria-label={`Role for ${name}`}
              defaultValue={member.role}
              disabled={changing}
              onChange={(event) => submitRole(event.target.value)}
            />
            <AlertDialog>
              <AlertDialogTrigger render={<Button variant="ghost" size="sm" aria-label={`Remove ${name}`} />}>
                Remove
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remove {isSelf ? "yourself" : name}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {isSelf
                      ? "You will lose access to this workspace immediately. Another admin would have to invite you back."
                      : "They will lose access to this workspace immediately. You can invite them again later."}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <FormMessage state={removeState} />
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <form action={remove}>
                    <input type="hidden" name="userId" value={member.id} />
                    <SubmitButton variant="destructive" className="w-full">
                      Remove
                    </SubmitButton>
                  </form>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        ) : (
          <span className="text-muted-foreground capitalize">{member.role}</span>
        )}
      </div>
      <FormMessage state={roleState} />
    </li>
  );
}
