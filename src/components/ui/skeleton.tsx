import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A grey stand-in for text or a control. Wrap a group of them in Loading. */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn("block rounded-md bg-foreground/[0.06]", className)} />;
}

/**
 * Stays invisible for the first moments, so a quick load never flickers. The group pulses as one
 * layer, which costs the browser far less than animating every bar.
 */
export function Loading({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div role="status" className="skeleton-in">
      <span className="sr-only">{label}</span>
      <div className={cn("motion-safe:animate-pulse", className)}>{children}</div>
    </div>
  );
}

/** For pages that are a heading above a list. The heading is real, so it does not change. */
export function ListLoading({ title }: { title: string }) {
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <div className="flex min-h-8 items-center">
        <h1>{title}</h1>
      </div>
      <Loading
        label={`Loading ${title.toLowerCase()}`}
        className="divide-y divide-border/60 rounded-2xl border bg-card shadow-(--card-shadow)"
      >
        {["w-1/2", "w-2/3", "w-2/5", "w-3/5", "w-1/2"].map((width, row) => (
          <div key={row} className="grid gap-2 px-4 py-3.5">
            <Skeleton className={cn("h-3.5", width)} />
            <Skeleton className="h-3 w-1/3" />
          </div>
        ))}
      </Loading>
    </div>
  );
}
