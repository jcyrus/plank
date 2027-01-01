import type { ReactNode } from "react";
import { BoardHeader } from "@/components/board/board-header";
import { DocsFrame } from "@/components/docs/docs-frame";
import { loadDocs } from "@/lib/docs-page";

interface Props {
  children: ReactNode;
  params: Promise<{ slug: string; key: string }>;
}

/** The list of pages stays put while pages open beside it. */
export default async function DocsLayout({ children, params }: Props) {
  const { slug, key } = await params;
  const { board, pages, guest, canEdit, hasChat } = await loadDocs(slug, key);
  return (
    <div className="grid gap-5">
      <BoardHeader slug={slug} board={board} chat={hasChat} />
      <DocsFrame slug={slug} boardId={board.id} boardKey={board.key} pages={pages} guest={guest} canEdit={canEdit}>
        {children}
      </DocsFrame>
    </div>
  );
}
