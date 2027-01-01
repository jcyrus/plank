import type { Metadata } from "next";
import { Markdown } from "@/components/board/markdown";
import { PageView } from "@/components/docs/page-view";
import { loadDoc, loadDocs } from "@/lib/docs-page";

type Props = PageProps<"/w/[slug]/b/[key]/docs/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, key, id } = await params;
  return { title: (await loadDoc(slug, key, id)).title };
}

export default async function DocPage({ params, searchParams }: Props) {
  const { slug, key, id } = await params;
  const { edit } = await searchParams;
  const { board, pages, canEdit, isAdmin } = await loadDocs(slug, key);
  const page = await loadDoc(slug, key, id);
  return (
    <PageView
      // Another page starts afresh, without the editor of the last one.
      key={page.id}
      slug={slug}
      boardId={board.id}
      boardKey={board.key}
      page={page}
      table={page.table}
      pages={pages}
      canEdit={canEdit}
      isAdmin={isAdmin}
      startEditing={edit !== undefined && canEdit && !page.archived}
      rendered={<Markdown id={page.id}>{page.body}</Markdown>}
    />
  );
}
