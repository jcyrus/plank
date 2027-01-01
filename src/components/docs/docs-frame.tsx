"use client";

import { ArchiveIcon, FilesIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { ErrorBanner } from "@/components/board/task-bits";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { PageSummary } from "@/lib/page-tree";
import { cn } from "@/lib/utils";
import { PageTree } from "./page-tree";
import { useNewPage } from "./use-new-page";

interface Props {
  slug: string;
  boardId: string;
  boardKey: string;
  pages: PageSummary[];
  guest: boolean;
  canEdit: boolean;
  children: ReactNode;
}

/** The list of pages beside the open one, or behind a button on a phone. */
export function DocsFrame({ slug, boardId, boardKey, pages, guest, canEdit, children }: Props) {
  const [open, setOpen] = useState(false);
  const { create, pending, error, dismiss } = useNewPage(slug, boardId, boardKey);
  const list = (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-2">
      {canEdit && (
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => {
              setOpen(false);
              create();
            }}
          >
            <PlusIcon /> New page
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => {
              setOpen(false);
              create({ kind: "table" });
            }}
          >
            <PlusIcon /> New table
          </Button>
        </div>
      )}
      <PageTree slug={slug} boardId={boardId} boardKey={boardKey} pages={pages} canEdit={canEdit} onOpen={() => setOpen(false)} />
      {!guest && (
        <Link
          href={`/w/${slug}/b/${boardKey}/docs/archive`}
          onClick={() => setOpen(false)}
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "justify-start gap-[5px] pl-2 text-muted-foreground")}
        >
          <ArchiveIcon /> Archived pages
        </Link>
      )}
    </div>
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-6">
      <aside aria-label="Knowledgebase pages" className="max-md:hidden md:-m-1 md:p-1 md:sticky md:top-16 md:max-h-[calc(100dvh-5rem)] md:self-start md:overflow-y-auto plank-scroll">
        {list}
      </aside>
      <Button variant="outline" size="sm" className="justify-self-start md:hidden" onClick={() => setOpen(true)}>
        <FilesIcon /> Pages
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left">
          <SheetHeader className="border-b pb-3.5">
            <SheetTitle>Pages</SheetTitle>
          </SheetHeader>
          <div className="plank-scroll overflow-y-auto px-3 pb-6">{list}</div>
        </SheetContent>
      </Sheet>
      <div className="grid min-w-0 content-start gap-4">
        <ErrorBanner message={error} onDismiss={dismiss} />
        {children}
      </div>
    </div>
  );
}
