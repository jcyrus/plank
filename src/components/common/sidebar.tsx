"use client";

import { InboxIcon, type LucideIcon, CheckIcon, ChevronsUpDownIcon, KanbanIcon, PlusIcon, SettingsIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useRefreshOnFocus } from "@/hooks/use-refresh-on-focus";
import type { ReactNode } from "react";
import { CommandMenu } from "./command-menu";
import { SignalFlag } from "@/components/common/signal-flag";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { signOut } from "@/components/common/sign-out-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Accent } from "@/lib/roles";
import { cn } from "@/lib/utils";

interface WorkspaceLink {
  slug: string;
  name: string;
  accent: Accent;
}
interface Props {
  current: WorkspaceLink;
  workspaces: WorkspaceLink[];
  isAdmin: boolean;
  canCreate: boolean;
  user: { name: string; email: string };
  boards: { key: string; name: string }[];
  unread: number;
}

const trigger =
  "flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-accent";

function NavLink({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex shrink-0 items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground -outline-offset-2 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
        active && "bg-accent font-medium text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

export function Sidebar({ current, workspaces, isAdmin, canCreate, user, boards, unread }: Props) {
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const base = `/w/${current.slug}`;
  useRefreshOnFocus();
  const links: { href: string; label: string; icon: LucideIcon; count?: number }[] = [
    { href: `${base}/inbox`, label: "Inbox", icon: InboxIcon, count: unread },
    { href: `${base}/members`, label: "Members", icon: UsersIcon },
    ...(isAdmin ? [{ href: `${base}/settings`, label: "Settings", icon: SettingsIcon }] : []),
  ];

  return (
    <div className="flex items-center gap-1 border-b bg-sidebar p-2 md:sticky md:top-0 md:h-dvh md:flex-col md:items-stretch md:border-r md:border-b-0">
      <DropdownMenu>
        <DropdownMenuTrigger className={trigger} aria-label={`Switch workspace, current: ${current.name}`}>
          <SignalFlag slug={current.slug} accent={current.accent} />
          <span className="truncate font-semibold max-md:max-w-28">{current.name}</span>
          <ChevronsUpDownIcon className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
            {workspaces.map((workspace) => (
              <DropdownMenuItem key={workspace.slug} render={<Link href={`/w/${workspace.slug}`} />}>
                <SignalFlag slug={workspace.slug} accent={workspace.accent} />
                <span className="truncate">{workspace.name}</span>
                {workspace.slug === current.slug && <CheckIcon className="ml-auto" aria-label="Current" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          {canCreate && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem render={<Link href="/workspaces/new" />}>
                <PlusIcon /> New workspace
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <CommandMenu slug={current.slug} boards={boards} isAdmin={isAdmin} />

      <nav aria-label="Boards" className="flex min-h-0 min-w-0 gap-0.5 overflow-auto md:mt-2 md:flex-col">
        {boards.map(({ key, name }) => {
          const href = `${base}/b/${key}`;
          return (
            <NavLink key={key} href={href} active={pathname === href || pathname.startsWith(`${href}/`)}>
              <KanbanIcon className="size-4 shrink-0 max-md:hidden" />
              <span className="truncate max-md:max-w-24">{name}</span>
            </NavLink>
          );
        })}
        {isAdmin && (
          <NavLink href={`${base}/boards/new`} active={pathname === `${base}/boards/new`}>
            <PlusIcon className="size-4 shrink-0" />
            <span className="max-md:sr-only">New board</span>
          </NavLink>
        )}
      </nav>

      <nav aria-label="Workspace" className="flex gap-0.5 md:mt-2 md:flex-col md:border-t md:pt-2">
        {links.map(({ href, label, icon: Icon, count }) => (
          <NavLink key={href} href={href} active={pathname === href}>
            <Icon className="size-4 shrink-0" />
            <span className="max-md:sr-only">{label}</span>
            {count ? (
              <span className="ml-auto rounded-full bg-primary px-1.5 text-[11px] leading-4 font-semibold text-primary-foreground">
                {count > 99 ? "99+" : count}
                <span className="sr-only"> unread</span>
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-1 md:mt-auto md:ml-0">
        <DropdownMenu>
          <DropdownMenuTrigger className={cn(trigger, "md:flex-1")} aria-label="Your account">
            <span
              aria-hidden
              className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
            >
              {[...user.name][0]?.toUpperCase()}
            </span>
            <span className="truncate max-md:hidden">{user.name}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
              <DropdownMenuItem render={<Link href={`/welcome?next=${encodeURIComponent(pathname)}`} />}>
                Change your name
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
              <DropdownMenuLabel>Appearance</DropdownMenuLabel>
              <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system">Match system</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void signOut()}>Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ThemeToggle className="text-muted-foreground max-md:hidden" />
      </div>
    </div>
  );
}
