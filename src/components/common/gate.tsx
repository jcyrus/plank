import type { ReactNode } from "react";

/** The narrow layout for screens outside a workspace. */
export function Gate({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-muted p-4">
      <div className="w-full max-w-sm">
        <p className="mb-3 font-semibold tracking-tight [font-stretch:125%]">Plank</p>
        <div className="grid gap-5 rounded-xl border bg-card p-6">{children}</div>
      </div>
    </main>
  );
}
