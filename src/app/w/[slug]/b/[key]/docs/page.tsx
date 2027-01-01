import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EmptyDocs } from "@/components/docs/empty-docs";
import { loadDocs } from "@/lib/docs-page";

export const metadata: Metadata = { title: "Knowledgebase" };

/** Opens the first page, or explains what goes here. */
export default async function DocsPage({ params }: PageProps<"/w/[slug]/b/[key]/docs">) {
  const { slug, key } = await params;
  const { board, pages, guest, canEdit } = await loadDocs(slug, key);
  const first = pages.find(({ parentId }) => parentId === null);
  if (first) redirect(`/w/${encodeURIComponent(slug)}/b/${board.key}/docs/${first.id}`);
  return <EmptyDocs slug={slug} boardId={board.id} boardKey={board.key} guest={guest} canEdit={canEdit} />;
}
