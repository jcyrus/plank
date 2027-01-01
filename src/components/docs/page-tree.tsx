"use client";

import { ChevronRightIcon, FileTextIcon, Table2Icon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import type { PageSummary } from "@/lib/page-tree";
import { cn } from "@/lib/utils";
import { PageMenu } from "./page-menu";

interface Props {
  slug: string;
  boardId: string;
  boardKey: string;
  pages: PageSummary[];
  canEdit: boolean;
  onOpen: () => void;
}

/** Nested links, as plain lists: Tab and the links' own keys reach everything. */
export function PageTree(props: Props) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const { pages } = props;
  const children = useMemo(() => {
    const below = new Map<string | null, PageSummary[]>();
    for (const page of pages) below.set(page.parentId, [...(below.get(page.parentId) ?? []), page]);
    return below;
  }, [pages]);
  if (!pages.length) return null;
  return (
    <nav aria-label="Pages">
      <Level
        {...props}
        below={children}
        parentId={null}
        closed={closed}
        onToggle={(id) =>
          setClosed((current) => {
            const next = new Set(current);
            if (!next.delete(id)) next.add(id);
            return next;
          })
        }
      />
    </nav>
  );
}

function Level({ parentId, below, closed, onToggle, ...props }: Props & { parentId: string | null; below: Map<string | null, PageSummary[]>; closed: ReadonlySet<string>; onToggle: (id: string) => void }) {
  const pathname = usePathname();
  const { slug, boardKey, boardId, pages, canEdit, onOpen } = props;
  return (
    <ul className={cn("grid grid-cols-[minmax(0,1fr)] gap-px", parentId && "ml-3 border-l border-border/70 pl-1.5")}>
      {below.get(parentId)?.map((page) => {
        const href = `/w/${slug}/b/${boardKey}/docs/${page.id}`;
        const active = pathname === href;
        const nested = below.has(page.id);
        const expanded = !closed.has(page.id);
        return (
          <li key={page.id}>
            <div className={cn("group/page flex items-center rounded-[8px] pl-1 transition-colors hover:bg-foreground/[0.045]", active && "bg-foreground/[0.07]")}>
              {nested ? (
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-label={`Pages under ${page.title}`}
                  onClick={() => onToggle(page.id)}
                  className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ChevronRightIcon aria-hidden className={cn("size-3.5 transition-transform", expanded && "rotate-90")} />
                </button>
              ) : (
                <span aria-hidden className="grid size-6 shrink-0 place-items-center text-muted-foreground/80">
                  {page.kind === "table" ? <Table2Icon className="size-3.5" /> : <FileTextIcon className="size-3.5" />}
                </span>
              )}
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                onClick={onOpen}
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-1.5 pr-1 text-[13px] pointer-coarse:py-2.5 text-muted-foreground -outline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                  active && "font-medium text-foreground",
                )}
              >
                <span className="truncate">{page.title}</span>
                {canEdit && page.shared && <UsersIcon aria-label="Shared with guests" className="size-3 shrink-0" />}
              </Link>
              {canEdit && (
                <PageMenu
                  slug={slug}
                  boardId={boardId}
                  boardKey={boardKey}
                  page={page}
                  pages={pages}
                  onAdded={onOpen}
                  className="md:[@media(hover:hover)]:opacity-0 group-hover/page:opacity-100 group-focus-within/page:opacity-100 aria-expanded:opacity-100"
                />
              )}
            </div>
            {nested && expanded && <Level {...props} below={below} parentId={page.id} closed={closed} onToggle={onToggle} />}
          </li>
        );
      })}
    </ul>
  );
}
