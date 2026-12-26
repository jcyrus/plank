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
    <div className="grid max-w-md gap-6">
      <h1>New board</h1>
      <NewBoardForm slug={slug} />
      <p className="text-muted-foreground">
        Moving from Plane?{" "}
        <Link href={`/w/${slug}/import`} className="text-foreground underline underline-offset-4">
          Import a project
        </Link>
      </p>
    </div>
  );
}
