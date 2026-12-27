"use client";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import type { Member } from "@/services/members";
import { MemberRow } from "./member-row";

export function Directory({
  members,
  slug,
  userId,
  isAdmin,
}: {
  members: Member[];
  slug: string;
  userId: string;
  isAdmin: boolean;
}) {
  const [query, setQuery] = useState("");
  const visible = members.filter((m) => (m.name + " " + m.email).toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <section className="grid gap-2.5" aria-labelledby="people">
      <div className="flex items-center gap-2 px-1">
        <h2 id="people">
          {members.length} {members.length === 1 ? "person" : "people"}
        </h2>
      </div>
      <Input
        type="search"
        aria-label="Search people"
        placeholder="Search by name or email"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!visible.length && <p role="status">No matching people.</p>}
      <ul className="divide-y divide-border/60 rounded-2xl border border-border/80 bg-card shadow-(--card-shadow)">
        {visible.map((member) => (
          <MemberRow key={member.id} slug={slug} member={member} isSelf={member.id === userId} canManage={isAdmin} />
        ))}
      </ul>
    </section>
  );
}
