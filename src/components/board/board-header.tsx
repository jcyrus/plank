"use client";

import { LockIcon } from "lucide-react";
import type { ReactNode } from "react";
import { SidebarRevealButton } from "@/components/common/workspace-shell";
import type { BoardSummary } from "@/services/boards";
import { BoardTabs } from "./board-tabs";

/** The bar above a board's other pages. The board itself has its own, with filters. */
export function BoardHeader({ slug, board, chat, children }: { slug: string; board: BoardSummary; chat: boolean; children?: ReactNode }) {
  return (
    <header
      data-inline-sidebar-reveal=""
      className="glass-chrome sticky top-0 z-20 -mx-4 -mt-4 flex flex-wrap items-center gap-2 border-b px-4 py-2.5 md:-mx-6 md:-mt-5 md:px-6"
    >
      <div className="mr-auto flex min-w-0 flex-wrap items-center gap-2">
        <SidebarRevealButton />
        {board.visibility === "restricted" && <LockIcon aria-label="Restricted" className="size-4" />}
        {/* Not a heading: the page below has its own. */}
        <p className="truncate font-heading text-[1.375rem] leading-tight font-semibold tracking-[-0.022em]">{board.name}</p>
        <BoardTabs slug={slug} boardKey={board.key} chat={chat} />
      </div>
      {children}
    </header>
  );
}
