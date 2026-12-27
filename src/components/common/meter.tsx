import { cn } from "@/lib/utils";

/** How much of a limit is used. The number is always shown beside it as text. */
export function Meter({ percent, className }: { percent: number; className?: string }) {
  return (
    <span aria-hidden className={cn("block h-1.5 w-full overflow-hidden rounded-full bg-foreground/[0.09]", className)}>
      <span
        className={cn("block h-full rounded-full bg-primary", percent >= 100 ? "bg-destructive" : percent >= 80 && "bg-priority-high")}
        style={{ width: `${Math.min(percent, 100)}%` }}
      />
    </span>
  );
}
