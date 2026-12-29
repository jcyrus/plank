import type { Metadata } from "next";
import { Gate } from "@/components/common/gate";
import { assistantName, returnsTo, toSearchParams } from "@/lib/auth/assistants";
import { requestingAssistant } from "@/lib/auth/server";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { listConnectable } from "@/services/assistants";
import { ConnectForm } from "./connect-form";

export const metadata: Metadata = { title: "Connect an assistant" };

export default async function ConnectPage({ searchParams }: PageProps<"/connect">) {
  const user = await requireUser();
  const params = toSearchParams(await searchParams);
  const assistant = await requestingAssistant(params);
  if (!assistant) {
    return (
      <Gate>
        <h1>This request has expired</h1>
        <p className="text-muted-foreground">Go back to your assistant and connect Plank again.</p>
      </Gate>
    );
  }
  const workspaces = await withUser(user.id, (db) => listConnectable(db, user.id, assistant.clientId));
  const scopes = (params.get("scope") ?? "").split(" ");
  return (
    <Gate>
      <div className="grid gap-2">
        <h1 className="break-words">Connect {assistantName(assistant.name)} to Plank?</h1>
        <p className="text-muted-foreground">
          You are signed in as <span className="wrap-anywhere">{user.email}</span>. Continue only if you started this. You will be sent
          back to <strong className="font-medium wrap-anywhere text-foreground">{returnsTo(assistant.redirectUri)}</strong>.
        </p>
      </div>
      <div className="grid gap-1.5">
        <h2 className="text-sm">It will be able to</h2>
        <ul className="grid list-disc gap-1 pl-5 text-muted-foreground">
          <li>Read the boards, tasks, comments and board memory you can open</li>
          {scopes.includes("tasks:create") && <li>Create tasks as you, on boards you can edit</li>}
          {scopes.includes("tasks:edit") && <li>Edit and move tasks as you</li>}
          {scopes.includes("tasks:comment") && <li>Post comments as you</li>}
          {scopes.includes("memory:write") && <li>Append notes to shared board memory</li>}
        </ul>
        <p className="text-xs text-muted-foreground">
          What it reads goes to the company behind it. Changes require board edit access and workspace permission. It cannot delete anything.
        </p>
      </div>
      <ConnectForm query={params.toString()} workspaces={workspaces} />
    </Gate>
  );
}
