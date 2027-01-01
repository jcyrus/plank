"use client";

import {
  CheckIcon,
  ChevronsUpDownIcon,
  InboxIcon,
  HouseIcon,
  EllipsisIcon,
  KanbanIcon,
  LockIcon,
  type LucideIcon,
  MenuIcon,
  PanelLeftCloseIcon,
  PlugIcon,
  PlusIcon,
  SettingsIcon,
  ShieldCheckIcon,
  StarIcon,
  UsersIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { type MouseEvent, type ReactNode, useState } from "react";
import { boardPages } from "@/components/board/board-tabs";
import { signOut } from "@/components/common/sign-out-button";
import { SignalFlag } from "@/components/common/signal-flag";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { useWorkspaceSidebar } from "@/components/common/workspace-shell";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Meter } from "@/components/common/meter";
import { useRefreshOnFocus } from "@/hooks/use-refresh-on-focus";
import type { Accent } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { selectSettingsTab } from "./settings-tabs";
import { CommandMenu } from "./command-menu";

interface WorkspaceLink {
  slug: string;
  name: string;
  accent: Accent;
}
interface Props {
  guest: boolean;
  current: WorkspaceLink;
  workspaces: WorkspaceLink[];
  isAdmin: boolean;
  canCreate: boolean;
  user: { name: string; email: string };
  boards: { canManage: boolean; hasChats: boolean; visibility: string; key: string; name: string }[];
  unread: number;
  /** The person's AI use this month, where chat is on. */
  allowance: { ready: boolean; percent: number; instanceFull: boolean } | null;
}

const githubLink = {
  href: "https://github.com/jcyrus/plank",
  target: "_blank",
  rel: "noopener noreferrer",
};
const starLabel = "Star Plank on GitHub";

const trigger =
  "touch-target relative flex min-w-0 items-center gap-2 rounded-[9px] px-2 py-1.5 text-left transition-colors duration-150 outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 aria-expanded:bg-accent";

interface NavLinkProps {
  href: string;
  active: boolean;
  /** One of the links below it is the current page, and stands out instead. */
  parent?: boolean;
  className?: string;
  children: ReactNode;
}

function NavLink({ href, active, parent = false, className, children }: NavLinkProps) {
  return (
    <Link
      href={href}
      aria-current={active ? (parent ? "true" : "page") : undefined}
      className={cn(
        "group/nav flex shrink-0 items-center gap-2 rounded-[9px] px-2 py-1.5 text-[13px] font-medium text-muted-foreground pointer-coarse:py-2.5 -outline-offset-2 transition-[color,background-color,box-shadow] duration-150 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
        active &&
          !parent &&
          "bg-card text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.06),0_0_0_1px_rgba(15,23,42,0.05)] hover:bg-card dark:bg-white/[0.1] dark:shadow-none dark:ring-1 dark:ring-white/[0.08] dark:hover:bg-white/[0.12] [&_svg]:text-primary-text",
        active && parent && "text-foreground [&_svg]:text-primary-text",
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function Sidebar({ guest, current, workspaces, isAdmin, canCreate, user, boards, unread, allowance }: Props) {
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const { setCollapsed } = useWorkspaceSidebar();
  const base = `/w/${current.slug}`;
  const [menuOpen, setMenuOpen] = useState(false);
  function closeOnLink(event: MouseEvent): void {
    if ((event.target as Element).closest("a")) setMenuOpen(false);
  }
  useRefreshOnFocus();
  const links: { href: string; label: string; icon: LucideIcon; count?: number }[] = [
    { href: `${base}/inbox`, label: "Inbox", icon: InboxIcon, count: unread },
    ...(guest ? [] : [
      { href: `${base}/members`, label: "Members", icon: UsersIcon },
      { href: `${base}/assistants`, label: "Assistants", icon: PlugIcon },
    ]),
    ...(isAdmin ? [{ href: `${base}/settings`, label: "Settings", icon: SettingsIcon }] : []),
  ];

  /** Beside the page, and in the menu on phones. */
  const places = (
    <>
        <NavLink href={base} active={pathname === base}>
          <HouseIcon aria-hidden className="size-4 shrink-0" />
          Home
        </NavLink>
        <p className="px-2 pt-3 pb-1 text-[11px] font-semibold text-muted-foreground">
          Boards
        </p>
        <nav aria-label="Boards" className="flex min-w-0 shrink-0 flex-col gap-0.5">
          {boards.map(({ key, name, visibility, canManage, hasChats }) => {
            const href = `${base}/b/${key}`;
            const settings = `${href}/settings`;
            const open = pathname === href || pathname.startsWith(`${href}/`);
            const pages = open ? boardPages(href, hasChats || Boolean(allowance?.ready), pathname) : [];
            const tabLink = (tab: string) => (
              <Link
                href={`${settings}#${tab}`}
                onNavigate={(event) => {
                  if (pathname !== settings) return;
                  event.preventDefault();
                  selectSettingsTab(tab);
                }}
              />
            );
            return (
              <div key={key} className="min-w-0 shrink-0">
                <div className="group/board relative min-w-0 shrink-0">
                  <NavLink href={href} active={open} parent={pages.some(({ active }) => active)}>
                    <KanbanIcon className="size-4 shrink-0 text-muted-foreground/85 transition-colors group-hover/nav:text-foreground" />
                    {visibility === "restricted" && <LockIcon aria-label="Restricted" className="size-3 shrink-0" />}
                    <span className={cn("truncate", canManage && "mr-7")}>{name}</span>
                  </NavLink>
                  {canManage && (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label={`Board options for ${name}`}
                        className="absolute top-1/2 right-0.5 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground outline-none transition-[opacity,background-color,color] hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-expanded:bg-accent aria-expanded:text-foreground md:size-7 md:[@media(hover:hover)]:opacity-0 group-hover/board:opacity-100 group-focus-within/board:opacity-100 aria-expanded:opacity-100"
                      >
                        <EllipsisIcon aria-hidden className="size-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-48">
                        <DropdownMenuItem render={tabLink("general")}>
                          <SettingsIcon /> Board settings
                        </DropdownMenuItem>
                        <DropdownMenuItem render={tabLink("access")}>
                          <UsersIcon /> Manage members
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
                {open && (
                  <ul aria-label={`Pages of ${name}`} className="mt-0.5 mb-1 grid gap-0.5">
                    {pages.map((page) => (
                      <li key={page.href} className="grid">
                        {/* Lines up with the board's name. */}
                        <NavLink href={page.href} active={page.active} className="pl-8">
                          {page.label}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
          {isAdmin && (
            <NavLink href={`${base}/boards/new`} active={pathname === `${base}/boards/new`}>
              <PlusIcon className="size-4 shrink-0 text-muted-foreground/85" />
              New board
            </NavLink>
          )}
        </nav>

        <p className="px-2 pt-4 pb-1 text-[11px] font-semibold text-muted-foreground">
          Workspace
        </p>
        <nav aria-label="Workspace" className="flex flex-col gap-0.5">
          {links.map(({ href, label, icon: Icon, count }) => (
            <NavLink key={href} href={href} active={pathname === href}>
              <Icon className="size-4 shrink-0 text-muted-foreground/85 transition-colors group-hover/nav:text-foreground" />
              <span>{label}</span>
              {count ? (
                <span className="ml-auto rounded-full bg-primary px-1.5 text-[11px] leading-[18px] font-semibold text-primary-foreground tabular-nums">
                  {count > 99 ? "99+" : count}
                  <span className="sr-only"> unread</span>
                </span>
              ) : null}
            </NavLink>
          ))}
        </nav>
    </>
  );
  const usage = allowance?.ready && (
        <Link
          href={`${base}/assistants`}
          title="Your AI use this month"
          className="grid gap-1.5 rounded-[9px] px-2 py-1.5 text-[12px] -outline-offset-2 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span className="flex justify-between gap-2">
            <span className="font-medium">AI</span>
            <span className="text-muted-foreground tabular-nums">
              {allowance.percent >= 100 || allowance.instanceFull ? "Limit reached" : `${allowance.percent}% used`}
            </span>
          </span>
          <Meter percent={allowance.percent} />
        </Link>
      );

  return (
    <aside
      aria-label="Workspace navigation"
      className="flex items-center gap-1 border-b bg-sidebar p-2 md:h-full md:w-[14.75rem] md:flex-col md:items-stretch md:gap-0 md:border-r md:border-b-0 md:p-2.5"
    >
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetTrigger
          render={<Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground md:hidden" />}
          aria-label={unread ? `Menu, ${unread} unread` : "Menu"}
        >
          <MenuIcon />
          {unread > 0 && <span aria-hidden className="absolute top-1 right-1 size-2 rounded-full bg-primary ring-2 ring-sidebar" />}
        </SheetTrigger>
        <SheetContent side="left" className="bg-sidebar">
          <SheetHeader className="border-b pb-3.5">
            <SheetTitle>Menu</SheetTitle>
          </SheetHeader>
          {/* Also hears the links of the boards' own menus, which open on top of this one. */}
          <div className="flex min-h-0 flex-1 flex-col gap-2 px-2.5 pb-4" onClick={closeOnLink}>
            <div className="min-h-0 flex-1 overflow-y-auto plank-scroll">{places}</div>
            {usage}
          </div>
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 items-center gap-1 md:mb-2">
        <DropdownMenu>
          <DropdownMenuTrigger
            className={cn(trigger, "flex-1")}
            aria-label={`Switch workspace, current: ${current.name}`}
          >
            <SignalFlag slug={current.slug} accent={current.accent} />
            <span className="truncate text-[13.5px] font-semibold tracking-[-0.012em]">
              {current.name}
            </span>
            <ChevronsUpDownIcon className="ml-auto size-3.5 shrink-0 text-muted-foreground/80" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
              {workspaces.map((workspace) => (
                <DropdownMenuItem key={workspace.slug} render={<Link href={`/w/${workspace.slug}`} />}>
                  <SignalFlag slug={workspace.slug} accent={workspace.accent} />
                  <span className="truncate font-medium">{workspace.name}</span>
                  {workspace.slug === current.slug && (
                    <CheckIcon className="ml-auto text-primary-text" aria-label="Current" />
                  )}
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
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Hide sidebar"
          title="Hide sidebar (⌘\)"
          onClick={() => setCollapsed(true)}
          className="shrink-0 text-muted-foreground hover:text-foreground max-md:hidden"
        >
          <PanelLeftCloseIcon className="size-4" />
        </Button>
      </div>

      <CommandMenu slug={current.slug} boards={boards} isAdmin={isAdmin} />

      <div className="relative min-h-0 min-w-0 flex-1 overflow-auto pt-1 plank-scroll max-md:hidden">{places}</div>
      {usage && <div className="mt-2 grid max-md:hidden">{usage}</div>}
      <div className="flex items-center gap-1 md:mt-2 md:border-t md:border-border/70 md:pt-2.5">
        <DropdownMenu>
          <DropdownMenuTrigger className={cn(trigger, "md:flex-1")} aria-label="Your account">
            <span
              aria-hidden
              className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground shadow-xs"
            >
              {[...user.name][0]?.toUpperCase()}
            </span>
            <span className="truncate text-[13px] font-medium max-md:hidden">{user.name}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={6} className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="truncate font-normal">{user.email}</DropdownMenuLabel>
              <DropdownMenuItem render={<Link href={`/welcome?next=${encodeURIComponent(pathname)}`} />}>
                Change your name
              </DropdownMenuItem>
              <DropdownMenuItem render={<Link href="/security" />}>Sign-in methods</DropdownMenuItem>
              {canCreate && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-muted-foreground">Instance operator</DropdownMenuLabel>
                  <DropdownMenuItem render={<Link href="/operator" />}>
                    <ShieldCheckIcon aria-hidden /> Instance administration
                  </DropdownMenuItem>
                  <DropdownMenuItem render={<Link href="/operator/ai" />}>AI usage and limits</DropdownMenuItem>
                </>
              )}
              <DropdownMenuItem className="md:hidden" render={<a {...githubLink} />}>
                <StarIcon aria-hidden /> {starLabel}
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
        <a
          {...githubLink}
          title={starLabel}
          aria-label={starLabel}
          className={cn(
            buttonVariants({ variant: "ghost", size: "icon-sm" }),
            "text-muted-foreground hover:text-amber-700 max-md:hidden dark:hover:text-amber-400",
          )}
        >
          <StarIcon aria-hidden />
        </a>
        <ThemeToggle className="size-7.5 text-muted-foreground hover:text-foreground max-md:hidden" />
      </div>
    </aside>
  );
}
