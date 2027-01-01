import { sql } from "drizzle-orm";
import { LogOutIcon, PanelsTopLeftIcon, ShieldCheckIcon, ShieldMinusIcon } from "lucide-react";
import { PasskeyGate, readDirectory } from "../directory";

export const metadata = { title: "Activity log" };
const events = {
  workspace: ["Updated workspace", PanelsTopLeftIcon],
  grant: ["Granted operator access", ShieldCheckIcon],
  revoke: ["Revoked operator access", ShieldMinusIcon],
  signout: ["Ended browser sessions", LogOutIcon],
} as const;
type Change = { actor: string; target: string; action: keyof typeof events; occurred: string };

export default async function ActivityPage() {
  const result = await readDirectory(async (db, sid) =>
    (await db.execute<Change>(sql`select * from app.operator_history(${sid})`)).rows);
  return (
    <>
      <header className="grid gap-2">
        <h1>Activity log</h1>
        <p className="text-muted-foreground">The last 50 changes to operator access, browser sessions and workspace details. Times are in UTC.</p>
      </header>
      {result.locked ? <PasskeyGate directory="activity" /> : (
        <ol className="divide-y rounded-2xl border bg-card shadow-(--card-shadow)">
          {result.data.map((event, index) => {
            const [label, Icon] = events[event.action];
            const iso = new Date(event.occurred).toISOString();
            return (
              <li key={index} className="flex items-start gap-3 p-4">
                <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="grid flex-1 gap-1 wrap-anywhere lg:grid-cols-[1fr_auto]">
                  <p><span className="font-semibold">{label}</span> · {event.target}</p>
                  <p className="text-[13px] text-muted-foreground lg:col-start-1">By {event.actor}</p>
                  <time dateTime={iso} className="text-[13px] text-muted-foreground tabular-nums lg:col-start-2 lg:row-start-1">{iso.slice(0, 16).replace("T", " ")}</time>
                </div>
              </li>
            );
          })}
          {!result.data.length && <li className="p-6 text-muted-foreground">No changes recorded yet.</li>}
        </ol>
      )}
    </>
  );
}
