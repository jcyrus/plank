"use client";

import { ArrowRightIcon, BookOpenIcon, FileTextIcon, KanbanIcon, SearchIcon, SunMoonIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useIsClient } from "@/hooks/use-is-client";
import { chatOffered, openChat } from "@/lib/chat-opener";
import { mayLeave } from "@/lib/leave";
import { cn } from "@/lib/utils";
import type { FoundPage, FoundTask } from "@/services/search";

interface CommandText {
  id: string;
  group: "Tasks" | "Pages" | "Boards" | "Go to" | "Appearance";
  label: string;
  hint?: string;
}
/** A command opens a page or the board's chat, or changes the theme. */
type Command = CommandText & ({ href: string } | { theme: "light" | "dark" | "system" } | { chat: true });
interface Found {
  tasks: FoundTask[];
  pages: FoundPage[];
}
type Results = Found & { query: string; failed?: boolean };
const NOTHING: Found = { tasks: [], pages: [] };

interface Props {
  slug: string;
  boards: { key: string; name: string }[];
  isAdmin: boolean;
}

const GROUP_ICONS = {
  Tasks: FileTextIcon,
  Pages: BookOpenIcon,
  Boards: KanbanIcon,
  "Go to": ArrowRightIcon,
  Appearance: SunMoonIcon,
} as const;

function commandsFor({ slug, boards, isAdmin }: Props, query: string, { tasks, pages }: Found): Command[] {
  const base = `/w/${slug}`;
  const places: Command[] = [
    ...boards.map(({ key, name }): Command => ({ id: key, group: "Boards", label: name, hint: key, href: `${base}/b/${key}` })),
    ...(chatOffered() ? [{ id: "chat", group: "Go to", label: "Create with AI", hint: "A", chat: true } satisfies Command] : []),
    { id: "home", group: "Go to", label: "Home", href: base },
    { id: "inbox", group: "Go to", label: "Inbox", href: `${base}/inbox` },
    { id: "members", group: "Go to", label: "Members", href: `${base}/members` },
    { id: "assistants", group: "Go to", label: "Assistants", href: `${base}/assistants` },
    ...(isAdmin
      ? ([
          { id: "settings", group: "Go to", label: "Workspace settings", href: `${base}/settings` },
          { id: "new-board", group: "Go to", label: "New board", href: `${base}/boards/new` },
          { id: "import", group: "Go to", label: "Import tasks", href: `${base}/import` },
        ] satisfies Command[])
      : []),
    { id: "light", group: "Appearance", label: "Light theme", theme: "light" },
    { id: "dark", group: "Appearance", label: "Dark theme", theme: "dark" },
    { id: "system", group: "Appearance", label: "Match system theme", theme: "system" },
  ];
  const found = tasks.map(
    ({ id, boardKey, number, title, archived }): Command => ({
      id,
      group: "Tasks",
      label: title,
      hint: `${boardKey}-${number}${archived ? ", archived" : ""}`,
      href: `${base}/b/${boardKey}?task=${boardKey}-${number}`,
    }),
  );
  const texts = pages.map(
    ({ id, boardKey, title }): Command => ({ id, group: "Pages", label: title, hint: boardKey, href: `${base}/b/${boardKey}/docs/${id}` }),
  );
  const lower = query.toLowerCase();
  return [
    ...(query ? [...found, ...texts] : []),
    ...places.filter(({ label, hint }) => `${label} ${hint ?? ""}`.toLowerCase().includes(lower)),
  ];
}

export function CommandMenu({ slug, boards, isAdmin }: Props) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const id = useId();
  const isClient = useIsClient();
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const [results, setResults] = useState<Results>({ query: "", ...NOTHING });
  const query = text.trim();
  /** Set when Enter was pressed before the results for that text arrived. */
  const submitted = useRef<string | null>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      event.preventDefault();
      setOpen((value) => !value);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const openFirst = useEffectEvent((forQuery: string, found: Found) =>
    run(commandsFor({ slug, boards, isAdmin }, forQuery, found)[0]),
  );
  useEffect(() => {
    submitted.current = null;
    if (!open || !query) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/w/${slug}/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const found = (await response.json()) as Found;
        setResults({ query, ...found });
        if (submitted.current === query) openFirst(query, found);
      } catch {
        if (!controller.signal.aborted) setResults({ query, ...NOTHING, failed: true });
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, slug]);

  const commands = commandsFor({ slug, boards, isAdmin }, query, results);
  const index = Math.min(active, commands.length - 1);
  const settled = !query || results.query === query;

  function change(next: boolean) {
    setOpen(next);
    if (next) return;
    setText("");
    setActive(0);
    setResults({ query: "", ...NOTHING });
  }
  function run(command: Command | undefined) {
    if (!command) return;
    if ("theme" in command) {
      change(false);
      setTheme(command.theme);
      return;
    }
    if ("chat" in command) {
      change(false);
      // After this dialog has handed focus back.
      requestAnimationFrame(openChat);
      return;
    }
    if (!mayLeave(command.href)) return;
    change(false);
    router.push(command.href);
  }
  function move(step: number) {
    if (!commands.length) return;
    const next = (index + step + commands.length) % commands.length;
    setActive(next);
    list.current?.querySelector(`[id="${id}-${next}"]`)?.scrollIntoView({ block: "nearest" });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8.5 items-center gap-2 rounded-[9px] bg-card/85 px-2.5 text-[13px] text-muted-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04),0_0_0_1px_rgba(15,23,42,0.06)] -outline-offset-2 transition-[color,background-color,box-shadow] duration-150 hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring max-md:size-8 pointer-coarse:max-md:size-9 touch-target relative max-md:ml-auto max-md:justify-center max-md:bg-transparent max-md:px-0 max-md:shadow-none dark:bg-white/[0.06] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.07)] dark:hover:bg-white/[0.1]"
      >
        <SearchIcon className="size-3.5 shrink-0" />
        <span className="max-md:sr-only">Search</span>
        <kbd
          className="ml-auto rounded-[5px] bg-foreground/[0.05] px-1.5 py-0.5 text-[11px] leading-none font-medium text-muted-foreground max-md:hidden"
          aria-hidden
        >
          {isClient && (/Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘K" : "Ctrl K")}
        </kbd>
      </button>
      {/* Removed at once on closing. Left to fade out, it could be reused behind a task, hidden from screen readers. */}
      {open && (
        <Dialog open onOpenChange={change}>
          <DialogContent showCloseButton={false} className="top-[14%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[540px]">
            <DialogTitle className="sr-only">Search</DialogTitle>
            <div className="flex items-center gap-2.5 border-b border-border/80 px-4">
              <SearchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <input
                autoFocus
                role="combobox"
                aria-label="Search tasks, pages and boards"
                aria-expanded={commands.length > 0}
                aria-controls={id}
                aria-activedescendant={commands.length ? `${id}-${index}` : undefined}
                placeholder="Search tasks and pages, or go to a board"
                value={text}
                maxLength={200}
                onChange={(event) => {
                  setText(event.target.value);
                  setActive(0);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    move(event.key === "ArrowDown" ? 1 : -1);
                  }
                  if (event.key !== "Enter") return;
                  // Closing hands focus back at once, and the same key press would then click whatever has it.
                  event.preventDefault();
                  // Never open a match for older text: wait for the results, then open the first.
                  if (settled) run(commands[index]);
                  else submitted.current = query;
                }}
                className="w-full bg-transparent py-3.5 text-[15px] outline-none placeholder:text-muted-foreground"
              />
              <kbd
                aria-hidden
                className="shrink-0 rounded-[5px] border bg-foreground/[0.04] px-1.5 py-0.5 text-[10.5px] leading-none font-medium text-muted-foreground"
              >
                Esc
              </kbd>
            </div>
            <ul ref={list} id={id} role="listbox" aria-label="Results" className="plank-scroll max-h-80 overflow-y-auto p-1.5">
              {commands.map((command, i) => {
                const Icon = GROUP_ICONS[command.group];
                return (
                  <li key={`${command.group}-${command.id}`} role="presentation">
                    {command.group !== commands[i - 1]?.group && (
                      <div aria-hidden className="px-2.5 pt-2.5 pb-1 text-[11px] font-semibold text-muted-foreground">
                        {command.group}
                      </div>
                    )}
                    <div
                      id={`${id}-${i}`}
                      role="option"
                      aria-selected={i === index}
                      onMouseMove={() => i !== index && setActive(i)}
                      onClick={() => run(command)}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-[13.5px] transition-colors",
                        i === index && "bg-primary/10 text-foreground dark:bg-primary/20",
                      )}
                    >
                      <Icon
                        aria-hidden
                        className={cn(
                          "size-4 shrink-0 text-muted-foreground",
                          i === index && "text-primary-text",
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium">{command.label}</span>
                      {command.hint && (
                        <span className="shrink-0 rounded-[5px] bg-foreground/[0.05] px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                          {command.hint}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p role="status" className="px-4 py-3 text-[13px] text-muted-foreground empty:hidden">
              {query && settled && results.failed && "Search is not responding. Try again in a moment."}
              {query && settled && !results.failed && !commands.length && `Nothing matches "${query}".`}
            </p>
            <div className="flex items-center gap-4 border-t border-border/70 bg-foreground/[0.025] px-4 py-2 text-[11px] text-muted-foreground max-md:hidden">
              <span className="flex items-center gap-1">
                <kbd className="rounded-[4px] border bg-card/80 px-1 py-0.5 leading-none">↑↓</kbd> Navigate
              </span>
              <span className="flex items-center gap-1">
                <kbd className="rounded-[4px] border bg-card/80 px-1 py-0.5 leading-none">↵</kbd> Open
              </span>
              <span className="flex items-center gap-1">
                <kbd className="rounded-[4px] border bg-card/80 px-1 py-0.5 leading-none">Esc</kbd> Close
              </span>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
