"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useBoard } from "./board-context";

/** Says what just changed and offers to take it back. Errors stay until they are dismissed. */
export function UndoBar({ className }: { className?: string }) {
  const { undo } = useBoard();
  const { notice, error, hide, run } = undo;
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!notice) return;
    let timer: ReturnType<typeof setTimeout>;
    const later = (delay: number) => {
      timer = setTimeout(() => {
        // Never goes away under someone's pointer or focus.
        const inUse = bar.current?.matches(":hover") || bar.current?.contains(document.activeElement);
        if (inUse) later(1000);
        else hide();
      }, delay);
    };
    later(notice.offer || notice.detail ? 7000 : 2500);
    return () => clearTimeout(timer);
  }, [notice, hide]);

  const text = notice?.text ?? error;
  return (
    // Always here, even when empty, so that screen readers announce what appears in it.
    <div ref={bar} role="status" className={cn("pointer-events-none z-40 mx-auto w-fit max-w-full", className)}>
      {text && (
        <div
          className={cn(
            "glass-floating pointer-events-auto flex animate-in items-center gap-3 rounded-2xl py-1.5 pr-1.5 pl-4 text-[13px] text-popover-foreground duration-150 fade-in-0 slide-in-from-bottom-2",
            !notice && "border-destructive/40 text-destructive",
          )}
        >
          <span className="min-w-0 py-0.5 font-medium wrap-anywhere">{text}</span>
          {notice?.offer && (
            <Button variant="secondary" size="sm" className="rounded-[9px]" title="Undo (Ctrl Z or ⌘Z)" onClick={run}>
              Undo
              <kbd aria-hidden className="ml-0.5 text-[10.5px] font-normal text-muted-foreground max-sm:hidden">⌘Z</kbd>
            </Button>
          )}
          {!notice && (
            <Button variant="ghost" size="sm" className="rounded-[9px]" onClick={hide}>
              Dismiss
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
