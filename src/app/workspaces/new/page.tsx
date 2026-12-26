import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Gate } from "@/components/common/gate";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { isOperator } from "@/services/workspaces";
import { NewWorkspaceForm } from "./new-workspace-form";

export const metadata: Metadata = { title: "New workspace" };

export default async function NewWorkspacePage() {
  const user = await requireUser();
  if (!(await withUser(user.id, isOperator))) notFound();
  return (
    <Gate>
      <h1>New workspace</h1>
      <NewWorkspaceForm host={new URL(env().APP_URL).host} />
      <Link href="/" className="text-muted-foreground underline-offset-4 hover:underline">
        Cancel
      </Link>
    </Gate>
  );
}
