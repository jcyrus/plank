"use client";

import { useState } from "react";
import { ErrorBanner, LocalTime } from "@/components/board/task-bits";
import { Button } from "@/components/ui/button";
import { useMutation } from "@/hooks/use-mutation";
import { disconnectAssistantAction, setUsedHereAction } from "./actions";

interface ConnectionView {
  clientId: string;
  name: string;
  origin: string;
  lastUsedAt: Date | null;
  workspaces: string[];
  here: boolean;
}
interface Props {
  slug: string;
  workspace: string;
  /** Whether assistants can be used in this workspace. */
  allowed: boolean;
  connections: ConnectionView[];
}

export function Connections({ connections, ...props }: Props) {
  return (
    <section className="grid gap-3" aria-labelledby="connected">
      <h2 id="connected">Connected</h2>
      <p className="text-sm text-muted-foreground">Using a connection here starts with read access. Reconnect from your assistant to approve writes.</p>
      <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-(--card-shadow)">
        {connections.map((connection) => (
          <Row key={connection.clientId} {...props} {...connection} />
        ))}
      </ul>
    </section>
  );
}

function Row({ slug, workspace, allowed, clientId, name, origin, lastUsedAt, workspaces, here }: Omit<Props, "connections"> & ConnectionView) {
  const { mutate, pending, error, dismiss } = useMutation();
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="grid gap-3 px-4 py-3.5" data-saving={pending || undefined}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <div className="grid min-w-44 flex-1 gap-0.5">
          <p className="truncate font-semibold">{name}</p>
          <p className="text-[12px] text-muted-foreground">
            {workspaces.length ? `Can use ${workspaces.join(", ")}` : "Cannot use any workspace"}
          </p>
          <p className="text-[12px] text-muted-foreground">
            Connected from {origin}. {lastUsedAt ? <>Last used <LocalTime date={lastUsedAt} />.</> : "Not used yet."}
          </p>
        </div>
        {!confirming && (
          <div className="flex gap-2">
            {(here || allowed) && (
              <Button
                variant="outline"
                size="sm"
                disabled={pending}
                aria-label={here ? `Stop ${name} using ${workspace}` : `Let ${name} use ${workspace}`}
                onClick={() => mutate(() => setUsedHereAction(slug, { clientId, on: !here }))}
              >
                {here ? "Stop using here" : "Use here"}
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={pending} aria-label={`Disconnect ${name}`} onClick={() => setConfirming(true)}>
              Disconnect
            </Button>
          </div>
        )}
      </div>
      {confirming && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-44 flex-1">Disconnect {name} from every workspace? Its tasks, edits, comments and memory notes stay.</p>
          <Button variant="destructive" size="sm" disabled={pending} onClick={() => mutate(() => disconnectAssistantAction(slug, { clientId }))}>
            Disconnect now
          </Button>
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => setConfirming(false)}>
            Keep
          </Button>
        </div>
      )}
      <ErrorBanner message={error} onDismiss={dismiss} />
    </li>
  );
}
