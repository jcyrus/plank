"use client";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DeleteColumn } from "@/components/board/delete-column";
import { useMutation } from "@/hooks/use-mutation";
import type { BoardRole } from "@/lib/roles";
import type { Member } from "@/services/members";
import type { BoardColumn, BoardSummary } from "@/services/boards";
import { RoleSelect } from "../../../members/role-select";
import {
  setBoardMemberAction,
  setVisibilityAction,
  createColumnAction,
  renameColumnAction,
  moveColumnAction,
} from "../../actions";

const panel = "grid min-w-0 gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)";
const row = "flex flex-wrap items-center gap-2 py-3";
type Person = Member & { override?: BoardRole; self: boolean };

export function Access({
  slug,
  board,
  members,
  admin,
}: {
  slug: string;
  board: BoardSummary;
  members: Person[];
  admin: boolean;
}) {
  const { mutate, pending, error } = useMutation();
  const [search, setSearch] = useState("");
  const restricted = board.visibility === "restricted";
  const inherited = members.filter((m) => m.role !== "admin" && !m.override);
  const visible = members.filter((m) => (m.name + " " + m.email).toLowerCase().includes(search.trim().toLowerCase()));
  const boardId = board.id;
  function toggle() {
    const message = restricted
      ? "Everyone in the workspace will see this board."
      : "Only workspace admins and people with explicit board roles will keep access. Assignments and notifications for people losing access will be removed.";
    if (
      window.confirm(
        message + " " + inherited.length + " people will " + (restricted ? "gain" : "lose") + " access. Continue?",
      )
    )
      mutate(() => setVisibilityAction(slug, { boardId, visibility: restricted ? "workspace" : "restricted" }));
  }
  function change(m: Person, role: BoardRole | null) {
    if (
      !role &&
      !window.confirm(
        restricted
          ? "Remove access and clear this person's assignments and notifications?"
          : "Restore the workspace role (" + m.role + ")?",
      )
    )
      return;
    mutate(() => setBoardMemberAction(slug, { boardId, userId: m.id, role }));
  }
  return (
    <section className={panel} aria-label="Board access">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Visibility</h2>
          <p className="mt-1 text-sm">
            {restricted ? "Restricted · Workspace admins and added people" : "Workspace · Everyone in this workspace"}
          </p>
        </div>
        {admin && (
          <Button variant="outline" size="sm" disabled={pending} onClick={toggle}>
            {restricted ? "Open to workspace" : "Restrict board"}
          </Button>
        )}
      </div>
      <div className="border-t pt-4">
        <h2>Board members · {members.length - (restricted ? inherited.length : 0)}</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Admins manage this board and its members. Members work on tasks. Viewers can read. Board roles override
          workspace roles.
        </p>
      </div>
      <Input
        type="search"
        aria-label="Find workspace member"
        placeholder="Find a workspace member by name or email"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <ul className="divide-y">
        {visible.map((m) => {
          const locked = m.role === "admin";
          const absent = restricted && !locked && !m.override;
          const role = locked ? "admin" : (m.override ?? m.role);
          const name = m.name || m.email;
          return (
            <li key={m.id} className={row}>
              <div className="min-w-40 flex-1">
                <p className="truncate font-medium">
                  {name}
                  {m.self ? " (you)" : ""}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {locked
                    ? "Workspace admin"
                    : absent
                      ? "No board access"
                      : m.override
                        ? "Board-specific"
                        : "Inherited"}{" "}
                  · {m.email}
                </p>
              </div>
              {locked || m.self ? (
                <span className="capitalize">{role}</span>
              ) : absent ? (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    change(m, new FormData(e.currentTarget).get("role") as BoardRole);
                  }}
                >
                  <RoleSelect
                    size="sm"
                    aria-label={"New board role for " + name}
                    defaultValue="member"
                    disabled={pending}
                  />
                  <Button size="sm" disabled={pending} type="submit" aria-label={"Add " + name}>
                    Add
                  </Button>
                </form>
              ) : (
                <>
                  <RoleSelect
                    size="sm"
                    aria-label={"Board role for " + name}
                    value={role}
                    disabled={pending}
                    onChange={(e) => change(m, e.target.value as BoardRole)}
                  />
                  {m.override ? (
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => change(m, null)}>
                      {restricted ? "Remove" : "Reset"}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => change(m, role)}
                      title="Keep this role even if the board becomes restricted"
                    >
                      Add explicitly
                    </Button>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
      {!visible.length && <p role="status">No matching workspace members.</p>}
      {admin && (
        <Link className="text-sm font-medium text-primary-text" href={`/w/${slug}/settings#members`}>
          Invite to workspace
        </Link>
      )}
    </section>
  );
}

export function Columns({ slug, boardId, columns }: { slug: string; boardId: string; columns: BoardColumn[] }) {
  const { mutate, pending, error } = useMutation();
  const [deleting, setDeleting] = useState<BoardColumn>();
  const [name, setName] = useState("");
  function move(columnId: string, index: number) {
    const others = columns.filter((c) => c.id !== columnId);
    mutate(() =>
      moveColumnAction(slug, { columnId, aboveId: others[index - 1]?.id ?? null, belowId: others[index]?.id ?? null }),
    );
  }
  return (
    <section className={panel}>
      <h2>Columns</h2>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          mutate(() => createColumnAction(slug, { boardId, name }), { onSuccess: () => setName("") });
        }}
      >
        <Input
          required
          maxLength={50}
          aria-label="New column"
          placeholder="New column"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" disabled={pending}>
          Add column
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="divide-y">
        {columns.map((c, i) => (
          <div key={c.id} className={row}>
            <form
              className="flex min-w-48 flex-1 gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const name = String(new FormData(e.currentTarget).get("name"));
                mutate(() => renameColumnAction(slug, { columnId: c.id, name }));
              }}
            >
              <Input
                key={c.name}
                name="name"
                required
                maxLength={50}
                defaultValue={c.name}
                aria-label={"Column name for " + c.name}
              />
              <Button type="submit" variant="outline" size="sm" disabled={pending}>
                Rename
              </Button>
            </form>
            <Button
              variant="ghost"
              size="sm"
              aria-label={"Move " + c.name + " up"}
              disabled={pending || !i}
              onClick={() => move(c.id, i - 1)}
            >
              ↑
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={"Move " + c.name + " down"}
              disabled={pending || i === columns.length - 1}
              onClick={() => move(c.id, i + 1)}
            >
              ↓
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive"
              aria-label={"Delete " + c.name}
              disabled={pending || columns.length === 1}
              onClick={() => setDeleting(c)}
            >
              Delete
            </Button>
          </div>
        ))}
      </div>
      {deleting && (
        <DeleteColumn
          slug={slug}
          open
          column={deleting}
          destinations={columns.filter((c) => c.id !== deleting.id)}
          onOpenChange={() => setDeleting(undefined)}
        />
      )}
    </section>
  );
}
