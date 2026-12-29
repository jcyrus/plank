"use client";

import { startTransition, useActionState, useState } from "react";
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
import { ChevronDownIcon, EllipsisIcon, LockIcon } from "lucide-react";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useMutation } from "@/hooks/use-mutation";
import { WORKSPACE_ROLES, type BoardRole } from "@/lib/roles";
import type { BoardSummary } from "@/services/boards";
import { setBoardMemberAction } from "../b/actions";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import type { DirectoryPerson } from "@/services/members";
import { manageGuestAction, removeGuestAction, changeRoleAction, removeMemberAction } from "../actions";
import { RoleSelect } from "./role-select";

interface Props {
  slug: string;
  member: DirectoryPerson;
  access: { board: BoardSummary; override?: BoardRole; role: BoardRole | null }[];
  names: string[];
  isSelf: boolean;
  canManage: boolean;
}

export function MemberRow({ slug, member, isSelf, canManage, access, names }: Props) {
  const [expanded, setExpanded] = useState(false);
  const { mutate, pending, error } = useMutation();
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
    <>
      <tr className="@max-2xl:grid @max-2xl:grid-cols-[1fr_auto] @max-2xl:gap-y-2 @max-2xl:p-3 @2xl:[&>td]:px-3 @2xl:[&>td]:py-3">
        <td className="col-span-2 min-w-0">
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="grid size-8 shrink-0 place-items-center rounded-full bg-column text-[11.5px] font-semibold text-foreground"
            >
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-medium">
                {name}
                {isSelf && <span className="font-normal text-muted-foreground"> (you)</span>}
              </p>
              {member.name && <p className="truncate text-[12px] text-muted-foreground">{member.email}</p>}
            </div>
          </div>
        </td>
        <td>
          {member.role === "guest" ? (
            <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">Guest</span>
          ) : canManage ? (
            <RoleSelect
              // Remounts after each attempt, so a refused change snaps back to the saved role.
              key={`${member.role}-${changing}`}
              size="sm"
              aria-label={`Role for ${name}`}
              defaultValue={member.role}
              disabled={changing}
              onChange={(event) => submitRole(event.target.value)}
            />
          ) : (
            <span className="text-muted-foreground capitalize">{member.role}</span>
          )}
          <FormMessage state={roleState} />
        </td>
        {canManage && (
          <td className="col-span-2 row-start-3 min-w-0">
            {access.length ? (
              <button
                type="button"
                aria-expanded={expanded}
                aria-label={`Board access for ${name}: ${names.join(", ") || "No boards"}`}
                onClick={() => setExpanded(!expanded)}
                className="-mx-1 flex min-h-8 w-full items-center gap-2 rounded-lg px-1 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="text-muted-foreground @2xl:hidden">Boards</span>
                <span className="truncate">{names.slice(0, 2).join(", ") || "No boards"}</span>
                {names.length > 2 && <span className="text-xs text-muted-foreground">+{names.length - 2}</span>}
                <ChevronDownIcon
                  aria-hidden
                  className={`ml-auto size-4 shrink-0 text-muted-foreground ${expanded ? "rotate-180" : ""}`}
                />
              </button>
            ) : (
              <span className="text-muted-foreground">No boards yet</span>
            )}
          </td>
        )}
        {canManage && (
          <td className="text-right">
            {member.role === "guest" ? (
              <GuestActions slug={slug} name={name} userId={member.id} />
            ) : (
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
            )}
          </td>
        )}
      </tr>
      {canManage && expanded && (
        <tr className="bg-secondary/30 @max-2xl:block">
          <td colSpan={4} className="px-4 py-3 @max-2xl:block">
            <p className="font-medium">Board access for {name}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {member.role === "guest"
                ? "Guests can manage tasks only on the boards you add them to."
                : member.role === "admin"
                ? "Workspace admins manage all boards."
                : "Board roles override the workspace role. Changes save automatically."}
            </p>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <ul className="mt-2 divide-y divide-border/60" aria-busy={pending}>
              {access.map(({ board, role, override }) => {
                const restricted = board.visibility === "restricted";
                return (
                  <li key={board.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0 flex-1 basis-28">
                      <p className="break-words">{board.name}</p>
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        {restricted && <LockIcon aria-hidden className="size-3" />}
                        {restricted ? "Restricted" : "Workspace"} · {board.key}
                      </span>
                    </div>
                    {member.role === "guest" ? (
                      <Button variant="outline" size="sm" disabled={pending}
                        aria-label={role ? `Remove ${name} from ${board.name}` : `Add ${name} to ${board.name}`}
                        onClick={() => {
                          if (!role) {
                            mutate(() => manageGuestAction(slug, { operation: "add", userId: member.id, boardId: board.id }));
                            return;
                          }
                          if (!window.confirm(`Remove ${name} from ${board.name}? This clears their assignments, notifications and saved filters on this board.`)) return;
                          const form = new FormData();
                          form.set("userId", member.id);
                          form.set("boardId", board.id);
                          mutate(() => removeGuestAction(slug, {}, form));
                        }}>
                        {role ? "Remove" : "Add to board"}
                      </Button>
                    ) : member.role === "admin" || isSelf ? (
                      <span className="capitalize">{role}</span>
                    ) : (
                      <NativeSelect
                        size="sm"
                        aria-label={`Role on ${board.name} for ${name}`}
                        value={override ?? ""}
                        disabled={pending}
                        onChange={(event) => {
                          const next = (event.target.value || null) as BoardRole | null;
                          if (
                            !next &&
                            restricted &&
                            !window.confirm(
                              `Remove ${name} from ${board.name}? This clears their assignments and notifications on this board.`,
                            )
                          )
                            return;
                          mutate(() =>
                            setBoardMemberAction(slug, { boardId: board.id, userId: member.id, role: next }),
                          );
                        }}
                      >
                        <NativeSelectOption value="">
                          {restricted ? "No access" : `Default (${member.role})`}
                        </NativeSelectOption>
                        {WORKSPACE_ROLES.map((value) => (
                          <NativeSelectOption key={value} value={value}>
                            {value.charAt(0).toUpperCase() + value.slice(1)}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    )}
                  </li>
                );
              })}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

function GuestActions({ slug, name, userId }: { slug: string; name: string; userId: string }) {
  const [operation, setOperation] = useState<"convert" | "remove" | null>(null);
  const { mutate, pending, error, dismiss } = useMutation();
  const convert = operation === "convert";
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="sm" aria-label={`Actions for ${name}`} />}>
          <EllipsisIcon aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem onClick={() => setOperation("convert")}>Make member</DropdownMenuItem>
          <DropdownMenuItem onClick={() => setOperation("remove")}>Remove guest</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={!!operation} onOpenChange={open => {
        if (!open && !pending) {
          setOperation(null);
          dismiss();
        }
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{convert ? `Make ${name} a workspace member?` : `Remove ${name} from this workspace?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {convert
                ? "They will immediately gain access to all workspace-visible boards and keep their current boards, including restricted ones. No invitation is required."
                : "They will lose access to every board in this workspace. This clears their assignments, notifications and saved filters."}
              {" "}Any outstanding invitations for this workspace will be revoked.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <FormMessage state={{ error }} />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button disabled={pending} variant={convert ? "default" : "destructive"} onClick={() => {
              if (operation) mutate(() => manageGuestAction(slug, { userId, operation }));
            }}>{convert ? "Make member" : "Remove guest"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
