import type { ReactNode } from "react";

/** The narrow layout for screens outside a workspace. */
export function Gate({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-column p-4 bg-[radial-gradient(ellipse_at_top,rgba(0,104,214,0.06),transparent_60%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(10,132,255,0.09),transparent_55%)]">
      <div className="w-full max-w-[24rem]">
        <div className="mb-5 flex items-center justify-center gap-2">
          <svg
            viewBox="0 0 20 20"
            aria-hidden
            className="size-6 shrink-0 rounded-[6px] shadow-[0_2px_6px_rgba(0,104,214,0.28)]"
          >
            <rect width="20" height="20" rx="5" fill="var(--primary)" />
            <path d="M4 4.5h12v2.75H4zM4 8.75h9v2.75H4zM4 13h6v2.75H4z" fill="#fff" />
          </svg>
          <span className="font-heading text-[17px] font-semibold tracking-[-0.02em]">Plank</span>
        </div>
        <div className="grid gap-5 rounded-2xl border border-border/80 bg-card p-7 shadow-[0_12px_36px_rgba(15,23,42,0.07),0_2px_8px_rgba(15,23,42,0.04)] dark:shadow-[0_18px_48px_rgba(0,0,0,0.45)]">
          {children}
        </div>
      </div>
    </main>
  );
}
