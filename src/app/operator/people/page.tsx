import { sql } from "drizzle-orm";
import { ShieldCheckIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasskeyGate, readDirectory } from "../directory";
import { Controls } from "./controls";

export const metadata = { title: "People and operators" };

type Person = { id: string; email: string; name: string; operator: boolean; memberships: string; browsers: string };

export default async function PeoplePage({ searchParams }: PageProps<"/operator/people">) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim().slice(0, 320) : "";
  const result = await readDirectory(async (db, sid, userId) => {
    const people = await db.execute<Person>(sql`select * from app.operator_people(${sid}, ${query})`);
    return { userId, people: people.rows };
  });
  return (
    <>
      <header className="grid gap-2">
        <h1>People and operators</h1>
        <p className="text-muted-foreground">Manage instance access and browser sessions. Workspace roles stay the same.</p>
      </header>
      {result.locked ? <PasskeyGate directory="people" /> : (
        <>
          <form className="flex gap-2" key={query}>
            <Input type="search" className="min-w-0 max-w-sm" name="q" aria-label="Find accounts" placeholder="Search by name or email" defaultValue={query} maxLength={320} />
            <Button type="submit">Search</Button>
            {query && <Link href="/operator/people" className="self-center text-primary-text">Clear</Link>}
          </form>
          <div className="min-w-0 rounded-2xl border bg-card shadow-(--card-shadow)">
            <div aria-hidden className="hidden items-center gap-3 border-b px-4 py-2.5 text-center text-xs font-medium text-muted-foreground lg:flex">
              <span className="flex-1 text-left">Account</span>
              <span className="w-24">Memberships</span>
              <span className="w-20">Sessions</span>
              <span className="w-20" />
            </div>
            <ul className="divide-y">
              {result.data.people.slice(0, 50).map(person => (
                <li key={person.id} className="flex items-center gap-3 px-4 py-3.5">
                  <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary font-semibold max-sm:hidden">
                    {[...(person.name || person.email)][0]?.toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h2 className="wrap-anywhere">{person.name || person.email}</h2>
                      {person.operator && <span className="flex items-center gap-1 text-xs font-medium text-primary-text"><ShieldCheckIcon className="size-3.5" aria-hidden /> Operator</span>}
                      {person.id === result.data.userId && <span className="text-muted-foreground">You</span>}
                    </div>
                    {person.name && <p className="text-[13px] wrap-anywhere text-muted-foreground">{person.email}</p>}
                    <p className="mt-1 text-xs text-muted-foreground tabular-nums lg:hidden">
                      {person.memberships} {person.memberships === "1" ? "membership" : "memberships"} · {person.browsers} {person.browsers === "1" ? "session" : "sessions"}
                    </p>
                  </div>
                  <dl className="hidden gap-3 text-center tabular-nums lg:flex">
                    <div className="w-24"><dt className="sr-only">Memberships</dt><dd>{person.memberships}</dd></div>
                    <div className="w-20"><dt className="sr-only">Sessions</dt><dd>{person.browsers}</dd></div>
                  </dl>
                  {person.id === result.data.userId
                    ? <Link href="/security?from=operator" className="flex min-h-11 w-20 items-center justify-center font-medium text-primary-text hover:underline">Sign-in</Link>
                    : <Controls id={person.id} email={person.email} operator={person.operator} active={Number(person.browsers) > 0} />}
                </li>
              ))}
              {!result.data.people.length && <li className="p-5">No matching accounts.</li>}
            </ul>
          </div>
          {result.data.people.length > 50 && <p>Showing the first 50 accounts. Narrow your search to find more.</p>}
        </>
      )}
    </>
  );
}
