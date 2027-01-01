"use client";

import { ChevronRightIcon, PanelsTopLeftIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { SignalFlag } from "@/components/common/signal-flag";
import { Input } from "@/components/ui/input";
import type { listDestinations } from "@/services/workspaces";

export function WorkspaceList({ spaces }: { spaces: Awaited<ReturnType<typeof listDestinations>> }) {
  const [query, setQuery] = useState("");
  const matches = spaces.filter(space => `${space.name} ${space.slug}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <section className="grid min-w-0 gap-2">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-2">
        <h2>Your workspaces <span className="ml-1 text-[13px] font-medium text-muted-foreground tabular-nums">{spaces.length}</span></h2>
        <Link href="/operator/workspaces" className="flex min-h-9 items-center gap-1 rounded-lg text-[13px] font-medium text-primary-text hover:underline pointer-coarse:min-h-11">
          Manage all <ChevronRightIcon aria-hidden className="size-4" />
        </Link>
      </div>
      <div className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-(--card-shadow)">
        {spaces.length > 5 && <div className="border-b p-3"><Input type="search" aria-label="Filter your workspaces" placeholder="Filter your workspaces" value={query} onChange={event => setQuery(event.target.value)} /></div>}
        {spaces.length === 0 ? (
          <div className="grid justify-items-center gap-2 px-5 py-8 text-center">
            <PanelsTopLeftIcon className="mb-1 size-8 text-primary-text" aria-hidden />
            <h3 className="font-semibold">Create your first workspace</h3>
            <p className="text-muted-foreground">Each client gets private boards and a separate team.</p>
            <Link href="/operator/setup" className="py-2 font-medium text-primary-text hover:underline">Set up Plank</Link>
          </div>
        ) : (
          <ul className="plank-scroll max-h-[22rem] divide-y overflow-y-auto">
            {matches.map(space => (
              <li key={space.id}>
                <Link href={`/w/${space.slug}`} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                  <SignalFlag slug={space.slug} accent={space.accent} className="size-8 rounded-lg" />
                  <div className="min-w-0 flex-1"><p className="truncate font-semibold">{space.name}</p><p aria-hidden className="truncate text-xs text-muted-foreground">/w/{space.slug}</p></div>
                  <span className="text-[13px] text-muted-foreground capitalize">{space.role}</span>
                  <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
            {!matches.length && <li className="p-4 text-muted-foreground">No matching workspaces.</li>}
          </ul>
        )}
      </div>
    </section>
  );
}
