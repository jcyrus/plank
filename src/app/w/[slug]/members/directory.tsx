"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import type { BoardRole } from "@/lib/roles";
import type { BoardSummary } from "@/services/boards";
import type { Member } from "@/services/members";
import { MemberRow } from "./member-row";

interface Props {
  members: Member[];
  boards: BoardSummary[];
  grants: { userId: string; boardId: string; role: BoardRole }[];
  slug: string;
  userId: string;
  isAdmin: boolean;
}

export function Directory({ members, boards, grants, slug, userId, isAdmin }: Props) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const roles = new Map(grants.map((g) => [g.userId + ":" + g.boardId, g.role]));
  const directory = members.map((member) => {
    const access = boards.map((board) => {
      const override = roles.get(member.id + ":" + board.id);
      const inherited = member.role === "admin" || board.visibility === "workspace";
      const role = member.role === "admin" ? "admin" : (override ?? (inherited ? member.role : null));
      return { board, override, role };
    });
    const names = access.filter((entry) => entry.role).map(({ board }) => board.name);
    return { member, access, names };
  });
  const visible = directory.filter(({ member, names }) =>
    [member.name, member.email, ...names].some((value) => value?.toLowerCase().includes(search)),
  );

  return (
    <section className="@container grid min-w-0 gap-3" aria-labelledby="people">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="people" className="pl-1">
          {members.length} {members.length === 1 ? "person" : "people"}
        </h2>
        <Input
          className="@md:max-w-72"
          type="search"
          aria-label="Search people"
          placeholder={boards.length ? "Search by name, email or board" : "Search by name or email"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {!visible.length ? (
        <p role="status" className="py-6 text-center text-sm text-muted-foreground">
          No matching people.
        </p>
      ) : (
        <div className="min-w-0 rounded-2xl border border-border/80 bg-card shadow-(--card-shadow)">
          <table aria-labelledby="people" className="w-full table-fixed text-left text-[13px] @max-2xl:block">
            <thead className="border-b text-xs text-muted-foreground @max-2xl:sr-only">
              <tr className="[&_th]:px-3 [&_th]:py-2.5 [&_th]:font-medium">
                <th scope="col">Member</th>
                <th scope="col" className="w-32">
                  Workspace role
                </th>
                {isAdmin && (
                  <th scope="col" className="w-[32%]">
                    Boards
                  </th>
                )}
                {isAdmin && (
                  <th scope="col" className="w-24">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 @max-2xl:block">
              {visible.map(({ member, access, names }) => (
                <MemberRow
                  key={member.id}
                  slug={slug}
                  member={member}
                  access={access}
                  names={names}
                  isSelf={member.id === userId}
                  canManage={isAdmin}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
