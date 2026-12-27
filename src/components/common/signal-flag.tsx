import type { Accent } from "@/lib/roles";
import { cn } from "@/lib/utils";

// Simplified from the International Code of Signals. Each path is the coloured part of the flag.
const PATTERNS = [
  "M10 0h10v20H10z", // halved
  "M0 0h20v7H0zM0 13h20v7H0z", // barred
  "M8 0h4v8h8v4h-8v8H8v-8H0V8h8z", // cross
  "M0 0h4l6 6 6-6h4v4l-6 6 6 6v4h-4l-6-6-6 6H0v-4l6-6-6-6z", // saltire
  "M0 0h10v10H0zM10 10h10v10H10z", // quartered
  "M6 6h8v8H6z", // centre square
  "M0 0h20v20H0zM5 5v10h10V5z", // border
  "M0 0h20L0 20z", // diagonal
  "M0 10 10 0l10 10-10 10z", // diamond
] as const;

function patternFor(slug: string): string {
  let hash = 0;
  for (const char of slug) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return PATTERNS[hash % PATTERNS.length] ?? PATTERNS[0];
}

/** A workspace's mark: a signal flag chosen by its address, in its colour. */
export function SignalFlag({ slug, accent, className }: { slug: string; accent: Accent; className?: string }) {
  return (
    <svg
      data-accent={accent}
      viewBox="0 0 20 20"
      aria-hidden
      className={cn("size-5 shrink-0 overflow-hidden rounded-[5px] shadow-[0_1px_2px_rgba(15,23,42,0.12)] ring-1 ring-black/8 dark:ring-white/15", className)}
    >
      <rect width="20" height="20" fill="var(--flag-field)" />
      <path d={patternFor(slug)} fill="var(--flag-mark)" fillRule="evenodd" />
    </svg>
  );
}
