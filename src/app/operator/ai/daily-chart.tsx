"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { chartTop, shortTokens } from "@/lib/usage-report";

const name = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export function DailyChart({ days }: { days: { day: string; tokens: number }[] }) {
  const [asTable, setAsTable] = useState(false);
  const top = chartTop(Math.max(...days.map(({ tokens }) => tokens)));
  return (
    <section aria-labelledby="days" className="grid gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)">
      <div className="flex items-center justify-between gap-4">
        <h2 id="days">Chat tokens per day</h2>
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setAsTable(!asTable)}>
          {asTable ? "Show chart" : "Show table"}
        </Button>
      </div>
      {asTable ? (
        <div className="plank-scroll max-h-52 overflow-y-auto">
          <table className="w-full tabular-nums">
            <thead className="text-left text-[12px] text-muted-foreground">
              <tr>
                <th scope="col" className="py-1.5 font-medium">Day</th>
                <th scope="col" className="py-1.5 text-right font-medium">Tokens</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {days.map(({ day, tokens }) => (
                <tr key={day}>
                  <td className="py-1.5">{name(day)}</td>
                  <td className="py-1.5 text-right">{tokens.toLocaleString("en-GB")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="pt-2 pl-11 tabular-nums">
          <div className="relative h-40">
            {[1, 0.5, 0].map((part) => (
              <div key={part} aria-hidden className="absolute inset-x-0 border-t border-border" style={{ bottom: `${part * 100}%` }}>
                <span className="absolute -top-2 right-full pr-2 text-[11px] text-muted-foreground">{shortTokens(top * part)}</span>
              </div>
            ))}
            <ul className="absolute inset-0 flex gap-0.5">
              {days.map(({ day, tokens }, index) => (
                <li key={day} className="relative min-w-0 flex-1">
                  <button
                    type="button"
                    aria-label={`${name(day)}: ${tokens.toLocaleString("en-GB")} tokens`}
                    className="group flex size-full cursor-default items-end justify-center rounded-t-[4px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <span
                      className="w-full max-w-5 rounded-t-[4px] bg-primary group-hover:brightness-115 group-focus-visible:brightness-115"
                      style={{ height: `${(tokens / top) * 100}%`, minHeight: tokens ? 2 : 0 }}
                    />
                    <span
                      aria-hidden
                      className={`pointer-events-none absolute bottom-full z-10 hidden rounded-lg border bg-popover px-2.5 py-1.5 text-[12px] whitespace-nowrap text-popover-foreground shadow-(--card-shadow-hover) group-hover:block group-focus-visible:block ${index < days.length / 2 ? "left-0" : "right-0"}`}
                    >
                      <strong className="font-semibold">{shortTokens(tokens)}</strong> on {name(day)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div aria-hidden className="mt-1.5 flex gap-0.5 text-[11px] text-muted-foreground">
            {days.map(({ day }, index) => (
              <span key={day} className="min-w-0 flex-1 overflow-visible text-center whitespace-nowrap">
                {index === 0 || (index + 1) % 7 === 0 ? index + 1 : ""}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
