"use client";

import { PanelLeftOpenIcon } from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "plank:sidebar-collapsed";
const CHANGE_EVENT = "plank:sidebar-change";

function subscribe(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) callback();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, callback);
  };
}

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeCollapsed(next: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
  } catch {
    // Ignore storage errors (private browsing, quota).
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

interface SidebarContextValue {
  collapsed: boolean;
  toggle: () => void;
  setCollapsed: (next: boolean) => void;
}

const SidebarContext = createContext<SidebarContextValue>({
  collapsed: false,
  toggle: () => undefined,
  setCollapsed: () => undefined,
});

export function useWorkspaceSidebar() {
  return useContext(SidebarContext);
}

export function SidebarRevealButton({ className }: { className?: string }) {
  const { collapsed, setCollapsed } = useWorkspaceSidebar();
  if (!collapsed) return null;
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Show sidebar"
      title="Show sidebar (⌘\)"
      onClick={() => setCollapsed(false)}
      className={cn("max-md:hidden text-muted-foreground hover:text-foreground", className)}
    >
      <PanelLeftOpenIcon />
    </Button>
  );
}

export function WorkspaceShell({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false);

  const setCollapsed = useCallback((next: boolean) => {
    writeCollapsed(next);
  }, []);

  const toggle = useCallback(() => {
    writeCollapsed(!readCollapsed());
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key === "\\") {
        event.preventDefault();
        toggle();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [toggle]);

  return (
    <SidebarContext value={{ collapsed, toggle, setCollapsed }}>
      <a
        href="#main"
        className="fixed top-2 left-2 z-50 -translate-y-16 rounded-[9px] bg-primary px-3.5 py-2 text-[13.5px] font-medium text-primary-foreground outline-none focus:translate-y-0 focus-visible:ring-3 focus-visible:ring-ring/40"
      >
        Skip to content
      </a>
      <div
        data-sidebar-collapsed={collapsed || undefined}
        className={cn(
          "group/shell grid min-h-dvh grid-cols-1 grid-rows-[auto_1fr] bg-background transition-[grid-template-columns] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] md:grid-rows-1",
          collapsed ? "md:grid-cols-[0px_1fr]" : "md:grid-cols-[14.75rem_1fr]",
        )}
      >
        <div
          className={cn(
            "min-w-0 md:sticky md:top-0 md:h-dvh md:overflow-hidden",
            collapsed && "md:pointer-events-none md:opacity-0",
          )}
        >
          {sidebar}
        </div>
        <main id="main" tabIndex={-1} className="relative outline-none min-w-0 p-4 md:px-6 md:py-5">
          {collapsed && (
            <div className="mb-3 max-md:hidden group-has-[[data-inline-sidebar-reveal]]/shell:hidden">
              <SidebarRevealButton className="glass-chrome border shadow-xs" />
            </div>
          )}
          {children}
        </main>
      </div>
    </SidebarContext>
  );
}
