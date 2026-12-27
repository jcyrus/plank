import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { loadWorkspace } from "@/lib/workspace-page";
import { NewBoardForm } from "./new-board-form";

export const metadata: Metadata = { title: "New board" };

export default async function NewBoardPage({ params }: PageProps<"/w/[slug]/boards/new">) {
  const { slug } = await params;
  if ((await loadWorkspace(slug, async ({ role }) => role)) !== "admin") notFound();
  return (
    <div className="mx-auto grid w-full max-w-lg gap-6">
      <h1>New board</h1>
      <section className="rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)">
        <NewBoardForm slug={slug} />
      </section>
      <p className="px-1 text-[13px] text-muted-foreground">
        Moving from Plane?{" "}
        <Link href={`/w/${slug}/import`} className="font-medium text-primary-text underline-offset-4 hover:underline">
          Import a project
        </Link>
      </p>
    </div>
  );
}
