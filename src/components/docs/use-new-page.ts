"use client";

import { useRouter } from "next/navigation";
import { createPageAction } from "@/app/w/[slug]/b/[key]/docs/actions";
import { useMutation } from "@/hooks/use-mutation";
import { mayLeave } from "@/lib/leave";
import type { PageSummary } from "@/lib/page-tree";

interface NewPage {
  parentId?: string | null;
  kind?: PageSummary["kind"];
  title?: string;
  body?: string;
}

/** Adds a page and opens it, ready to write. */
export function useNewPage(slug: string, boardId: string, boardKey: string, onAdded?: () => void) {
  const router = useRouter();
  const { mutate, pending, error, dismiss } = useMutation();
  function create({ parentId = null, kind = "doc", title = kind === "table" ? "Untitled table" : "Untitled", body = "" }: NewPage = {}): void {
    const docs = `/w/${slug}/b/${boardKey}/docs`;
    // Asked before anything is added, so that staying leaves no stray page behind.
    if (pending || !mayLeave(docs)) return;
    mutate(() => createPageAction(slug, { boardId, parentId, kind, title, body }), {
      onSuccess: ({ page }) => {
        if (!page) return;
        onAdded?.();
        router.push(`${docs}/${page.id}?edit`);
      },
    });
  }
  return { create, pending, error, dismiss };
}
