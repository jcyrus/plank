import { sql } from "drizzle-orm";
import Link from "next/link";
import { AccentPicker } from "@/components/common/accent-picker";
import { ActionForm, Field } from "@/components/common/form";
import { SignalFlag } from "@/components/common/signal-flag";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Workspace } from "@/lib/db/tenant";
import { PasskeyGate, readDirectory } from "../directory";
import { editWorkspace } from "./actions";

export const metadata = { title: "All workspaces" };
type Entry = Workspace & { members: string; admins: string };

export default async function WorkspacesPage({ searchParams }: PageProps<"/operator/workspaces">) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim().slice(0, 80) : "";
  const result = await readDirectory(async (db, sid) =>
    (await db.execute<Entry>(sql`select * from app.operator_workspaces(${sid}, ${query})`)).rows);
  return (
    <>
      <header className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1>All workspaces</h1>
          <Link href="/workspaces/new" className={buttonVariants({ size: "sm" })}>New workspace</Link>
        </div>
        <p className="text-muted-foreground">Changes to names and flags appear for everyone. Addresses and membership stay the same.</p>
      </header>
      {result.locked ? <PasskeyGate directory="workspaces" /> : (
        <>
          <form key={query} className="flex gap-2">
            <Input type="search" className="min-w-0 max-w-sm" name="q" aria-label="Find workspaces" placeholder="Name or address" defaultValue={query} maxLength={80} />
            <Button type="submit">Search</Button>
            {query && <Link href="/operator/workspaces" className="self-center text-primary-text">Clear</Link>}
          </form>
          <ul className="divide-y rounded-2xl border bg-card shadow-(--card-shadow)">
            {result.data.slice(0, 50).map(space => (
              <li key={space.id}>
                <details className="group">
                  <summary className="flex list-none items-center gap-3 rounded-xl px-4 py-3.5 hover:bg-accent focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
                    <SignalFlag slug={space.slug} accent={space.accent} className="size-8 rounded-lg" />
                    <div className="min-w-0 flex-1">
                      <h2 className="wrap-anywhere">{space.name}</h2>
                      <p className="text-[13px] wrap-anywhere text-muted-foreground">/w/{space.slug}</p>
                      <p className="mt-1 text-xs text-muted-foreground lg:hidden">
                        {space.members} {space.members === "1" ? "member" : "members"} · {space.admins} {space.admins === "1" ? "admin" : "admins"}
                      </p>
                    </div>
                    <span className="hidden w-48 text-[13px] text-muted-foreground tabular-nums lg:block">
                      {space.members} {space.members === "1" ? "member" : "members"} · {space.admins} {space.admins === "1" ? "admin" : "admins"}
                    </span>
                    <span className="text-[13px] font-medium text-primary-text">
                      <span className="group-open:hidden">Edit<span className="max-sm:sr-only"> workspace</span></span>
                      <span className="hidden group-open:inline">Close</span>
                    </span>
                  </summary>
                  <div className="max-w-lg px-4 pt-2 pb-5 sm:pl-15">
                    <ActionForm action={editWorkspace} submit="Save changes">
                      <input type="hidden" name="id" value={space.id} />
                      <input type="hidden" name="oldName" value={space.name} />
                      <input type="hidden" name="oldAccent" value={space.accent} />
                      <Field label="Workspace name" htmlFor={space.id}>
                        <Input id={space.id} name="name" defaultValue={space.name} maxLength={80} required />
                      </Field>
                      <AccentPicker slug={space.slug} defaultValue={space.accent} />
                    </ActionForm>
                  </div>
                </details>
              </li>
            ))}
            {!result.data.length && <li className="p-4">No matching workspaces.</li>}
          </ul>
          {result.data.length > 50 && <p>Showing the first 50 workspaces. Search by address to find a specific workspace.</p>}
        </>
      )}
    </>
  );
}
