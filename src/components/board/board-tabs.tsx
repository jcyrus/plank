"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Goes between a board's pages: its tasks and its knowledgebase. */
export function BoardTabs({ slug, boardKey }: { slug: string; boardKey: string }) {
  const pathname = usePathname();
  const base = `/w/${slug}/b/${boardKey}`;
  const docs = `${base}/docs`;
  const inDocs = pathname === docs || pathname.startsWith(`${docs}/`);
  const tabs = [
    { href: base, label: "Tasks", active: !inDocs },
    { href: docs, label: "Knowledgebase", active: inDocs },
  ];
  return (
    <nav aria-label="Board pages" className="flex shrink-0 items-center gap-0.5">
      {tabs.map(({ href, label, active }) => (
        <Link
          key={href}
          href={href}
          aria-current={active ? "page" : undefined}
          className="rounded-[8px] px-2.5 py-1 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.045] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40 aria-[current=page]:bg-foreground/[0.07] aria-[current=page]:text-foreground"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
