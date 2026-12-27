"use client";

import { SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useIsClient } from "@/hooks/use-is-client";
import { mayLeave } from "@/lib/leave";
import { cn } from "@/lib/utils";
import type { FoundTask } from "@/services/search";

interface CommandText {
  id: string;
  group: "Tasks" | "Boards" | "Go to" | "Appearance";
  label: string;
  hint?: string;
}
/** A command opens a page or changes the theme. */
type Command = CommandText & ({ href: string } | { theme: "light" | "dark" | "system" });
type Results = { query: string; tasks: FoundTask[]; failed?: boolean };

interface Props {
  slug: string;
  boards: { key: string; name: string }[];
  isAdmin: boolean;
}

function commandsFor({ slug, boards, isAdmin }: Props, query: string, tasks: FoundTask[]): Command[] {
  const base = `/w/${slug}`;
  const places: Command[] = [
    ...boards.map(({ key, name }): Command => ({ id: key, group: "Boards", label: name, hint: key, href: `${base}/b/${key}` })),
    { id: "inbox", group: "Go to", label: "Inbox", href: `${base}/inbox` },
    { id: "members", group: "Go to", label: "Members", href: `${base}/members` },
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
  const lower = query.toLowerCase();
  return [
    ...(query ? found : []),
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
  const [results, setResults] = useState<Results>({ query: "", tasks: [] });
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

  const openFirst = useEffectEvent((forQuery: string, tasks: FoundTask[]) =>
    run(commandsFor({ slug, boards, isAdmin }, forQuery, tasks)[0]),
  );
  useEffect(() => {
    submitted.current = null;
    if (!open || !query) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/w/${slug}/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const tasks = (await response.json()) as FoundTask[];
        setResults({ query, tasks });
        if (submitted.current === query) openFirst(query, tasks);
      } catch {
        if (!controller.signal.aborted) setResults({ query, tasks: [], failed: true });
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, slug]);

  const commands = commandsFor({ slug, boards, isAdmin }, query, results.tasks);
  const index = Math.min(active, commands.length - 1);
  const settled = !query || results.query === query;

  function change(next: boolean) {
    setOpen(next);
    if (next) return;
    setText("");
    setActive(0);
    setResults({ query: "", tasks: [] });
  }
  function run(command: Command | undefined) {
    if (!command) return;
    if ("theme" in command) {
      change(false);
      setTheme(command.theme);
      return;
    }
    if (!mayLeave()) return;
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
        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground -outline-offset-2 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring md:mt-2"
      >
        <SearchIcon className="size-4 shrink-0" />
        <span className="max-md:sr-only">Search</span>
        <kbd className="ml-auto font-sans text-xs max-md:hidden" aria-hidden>
          {isClient && (/Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘K" : "Ctrl K")}
        </kbd>
      </button>
      {/* Removed at once on closing. Left to fade out, it could be reused behind a task, hidden from screen readers. */}
      {open && (
        <Dialog open onOpenChange={change}>
          <DialogContent showCloseButton={false} className="top-[15%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-lg">
            <DialogTitle className="sr-only">Search</DialogTitle>
            <input
              autoFocus
              role="combobox"
              aria-label="Search tasks and boards"
              aria-expanded={commands.length > 0}
              aria-controls={id}
              aria-activedescendant={commands.length ? `${id}-${index}` : undefined}
              placeholder="Search tasks by title or key, or go to a board"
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
                // Never open a match for older text: wait for the results, then open the first.
                if (settled) run(commands[index]);
                else submitted.current = query;
              }}
              className="w-full border-b bg-transparent px-4 py-3 text-base outline-none placeholder:text-muted-foreground md:text-sm"
            />
            <ul ref={list} id={id} role="listbox" aria-label="Results" className="max-h-80 overflow-y-auto p-1.5">
              {commands.map((command, i) => (
                <li key={`${command.group}-${command.id}`} role="presentation">
                  {command.group !== commands[i - 1]?.group && (
                    <div aria-hidden className="px-2.5 pt-2 pb-1 text-xs text-muted-foreground">
                      {command.group}
                    </div>
                  )}
                  <div
                    id={`${id}-${i}`}
                    role="option"
                    aria-selected={i === index}
                    onMouseMove={() => i !== index && setActive(i)}
                    onClick={() => run(command)}
                    className={cn("flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-1.5", i === index && "bg-accent")}
                  >
                    <span className="min-w-0 flex-1 truncate">{command.label}</span>
                    {command.hint && <span className="shrink-0 text-xs text-muted-foreground">{command.hint}</span>}
                  </div>
                </li>
              ))}
            </ul>
            <p role="status" className="px-4 pb-3 text-muted-foreground empty:hidden">
              {query && settled && results.failed && "Search is not responding. Try again in a moment."}
              {query && settled && !results.failed && !commands.length && `Nothing matches "${query}".`}
            </p>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
