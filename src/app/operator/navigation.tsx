"use client";

import { ArrowLeftIcon, ChartColumnIcon, HistoryIcon, KeyRoundIcon, LayoutGridIcon, MenuIcon, PanelsTopLeftIcon, Settings2Icon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { SignOutButton } from "@/components/common/sign-out-button";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const destinations = [
  ["/operator", "Overview", LayoutGridIcon],
  ["/operator/workspaces", "All workspaces", PanelsTopLeftIcon],
  ["/operator/people", "People and operators", UsersIcon],
  ["/operator/activity", "Activity log", HistoryIcon],
  ["/operator/ai", "AI usage and limits", ChartColumnIcon],
  ["/operator/setup", "Setup and diagnostics", Settings2Icon],
] as const;

export function Navigation({ name, email, host }: { name: string; email: string; host: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const item = "flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11";
  const nav = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-3 pb-4">
      <nav aria-label="Administration" className="grid grid-cols-1 gap-1">
        {destinations.map(([href, label, Icon]) => (
          <Link key={href} href={href} aria-current={path === href ? "page" : undefined} onClick={() => setOpen(false)}
            className={cn(item, "group aria-[current=page]:bg-primary/10 aria-[current=page]:text-primary-text")}>
            <Icon className="size-[17px] shrink-0 text-muted-foreground group-aria-[current=page]:text-primary-text" aria-hidden />
            {label}
          </Link>
        ))}
      </nav>
      <Link href="/" className={cn(item, "mt-auto text-muted-foreground")}><ArrowLeftIcon className="size-4" aria-hidden />Back to Plank</Link>
      <div className="grid min-w-0 grid-cols-1 gap-1 border-t pt-4">
        <div className="mb-2 flex min-w-0 items-center gap-2.5 px-2">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 font-semibold text-primary-text">{[...name][0]?.toUpperCase()}</span>
          <div className="min-w-0">
            <p className="truncate font-semibold" title={name}>{name}</p>
            <p className="truncate text-xs text-muted-foreground" title={email}>{email}</p>
          </div>
        </div>
        <Link href="/security?from=operator" className={item}><KeyRoundIcon className="size-4" aria-hidden />Sign-in methods</Link>
        <div className="flex items-center justify-between">
          <SignOutButton variant="ghost" className="text-muted-foreground">Sign out</SignOutButton>
          <ThemeToggle className="max-md:hidden" />
        </div>
      </div>
    </div>
  );
  const brand = (
    <Link href="/operator" aria-label="Instance administration" className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-2">
      <svg viewBox="0 0 20 20" aria-hidden className="size-7 shrink-0 md:size-9">
        <rect width="20" height="20" rx="5" fill="var(--primary)" />
        <path d="M4 4.5h12v2.75H4zM4 8.75h9v2.75H4zM4 13h6v2.75H4z" fill="#fff" />
      </svg>
      <div className="min-w-0">
        <p className="text-[16px] font-semibold tracking-tight">Plank</p>
        <p className="truncate text-xs text-muted-foreground">{host}</p>
      </div>
    </Link>
  );
  return (
    <>
      <aside className="sticky top-0 hidden h-dvh flex-col border-r bg-sidebar md:flex">
        <div className="px-5 pt-7 pb-6">{brand}</div>
        {nav}
      </aside>
      <div className="glass-chrome sticky top-0 z-20 flex items-center justify-between gap-2 border-b px-3 py-2 md:hidden">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger render={<Button variant="ghost" size="icon" aria-label="Administration menu" />}><MenuIcon /></SheetTrigger>
          <SheetContent side="left" className="bg-sidebar">
            <SheetHeader><SheetTitle>Administration</SheetTitle></SheetHeader>
            {nav}
          </SheetContent>
        </Sheet>
        {brand}
        <ThemeToggle />
      </div>
    </>
  );
}
