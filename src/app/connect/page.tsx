import type { Metadata } from "next";
import { Gate } from "@/components/common/gate";
import { toSearchParams } from "@/lib/auth/assistants";
import { requestingAssistant } from "@/lib/auth/server";
import { requireUser } from "@/lib/auth/session";
import { ConnectForm } from "./connect-form";

export const metadata: Metadata = { title: "Connect an assistant" };

export default async function ConnectPage({ searchParams }: PageProps<"/connect">) {
  const user = await requireUser();
  const params = toSearchParams(await searchParams);
  const client = await requestingAssistant(params);
  if (!client) {
    return (
      <Gate>
        <h1>This request has expired</h1>
        <p className="text-muted-foreground">Go back to your assistant and connect Plank again.</p>
      </Gate>
    );
  }
  const scopes = (params.get("scope") ?? "").split(" ");
  return (
    <Gate>
      <h1>Connect {client.name ?? "an assistant"} to Plank?</h1>
      <p className="text-muted-foreground">
        You are signed in as {user.email}. This assistant chose its own name, so continue only if you started this. It will send you to{" "}
        <strong className="font-medium text-foreground">{new URL(params.get("redirect_uri")!).host}</strong>.
      </p>
      <ul className="grid list-disc gap-1 pl-5">
        {scopes.includes("tasks:read") && <li>See the workspaces, boards and tasks you can see</li>}
        {scopes.includes("tasks:create") && <li>Create tasks as you</li>}
      </ul>
      <ConnectForm query={params.toString()} />
    </Gate>
  );
}
