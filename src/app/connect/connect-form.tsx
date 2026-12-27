"use client";

import { useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import type { ConnectableWorkspace } from "@/services/assistants";
import { chooseWorkspacesAction } from "./actions";

const answer = z.object({ url: z.string() });

export function ConnectForm({ query, workspaces }: { query: string; workspaces: ConnectableWorkspace[] }) {
  const allowed = workspaces.filter((workspace) => workspace.allowed);
  const others = workspaces.filter((workspace) => !workspace.allowed);
  const [chosen, setChosen] = useState(() => allowed.filter((workspace) => workspace.chosen).map(({ id }) => id));
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [answered, setAnswered] = useState(false);

  async function decide(accept: boolean): Promise<void> {
    setPending(true);
    setError(undefined);
    try {
      if (accept) {
        const saved = await chooseWorkspacesAction({ query, workspaceIds: chosen });
        if (saved.error) {
          setError(saved.error);
          return setPending(false);
        }
      }
      const response = await fetch("/api/auth/oauth2/consent", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ accept, oauth_query: query }),
      });
      const result = answer.safeParse(await response.json());
      if (response.ok && result.success) {
        window.location.assign(result.data.url);
        // Stays on this page when the address opens an app.
        return setAnswered(true);
      }
      setError("This request has expired. Go back to your assistant and connect Plank again.");
    } catch {
      setError("Could not reach Plank. Check your connection and try again.");
    }
    setPending(false);
  }

  if (answered) return <p role="status">Going back to your assistant. You can close this page if it does not close itself.</p>;
  return (
    <form className="grid gap-4" onSubmit={(event) => (event.preventDefault(), void decide(true))}>
      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-semibold">Workspaces it can use</legend>
        {allowed.map(({ id, name, role }) => (
          <label
            key={id}
            className="flex cursor-pointer items-center gap-3 rounded-xl border border-border/80 px-3 py-2.5 has-focus-visible:ring-3 has-focus-visible:ring-ring/40"
          >
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-primary outline-none"
              checked={chosen.includes(id)}
              onChange={(event) =>
                setChosen((current) => (event.target.checked ? [...current, id] : current.filter((other) => other !== id)))
              }
            />
            <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
            {role === "viewer" && <span className="shrink-0 text-xs text-muted-foreground">Viewer</span>}
          </label>
        ))}
        {!allowed.length && (
          <p className="text-muted-foreground">
            None of your workspaces allow assistants yet. A workspace admin can turn them on in workspace settings.
          </p>
        )}
        {allowed.length > 0 && others.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Not allowed by an admin: {others.map(({ name }) => name).join(", ")}.
          </p>
        )}
      </fieldset>
      <div className="grid gap-2.5">
        {allowed.length > 0 && (
          <Button type="submit" size="lg" disabled={pending || !chosen.length}>
            Connect
          </Button>
        )}
        <Button type="button" size="lg" variant="outline" disabled={pending} onClick={() => void decide(false)}>
          Cancel
        </Button>
      </div>
      <p role="alert" className="text-destructive empty:hidden">
        {error}
      </p>
    </form>
  );
}
