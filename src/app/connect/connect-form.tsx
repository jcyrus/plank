"use client";

import { useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";

const answer = z.object({ url: z.string() });

export function ConnectForm({ query }: { query: string }) {
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function decide(accept: boolean): Promise<void> {
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch("/api/auth/oauth2/consent", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ accept, oauth_query: query }),
      });
      const result = answer.safeParse(await response.json());
      if (response.ok && result.success) return window.location.assign(result.data.url);
      setError("This request has expired. Go back to your assistant and connect Plank again.");
    } catch {
      setError("Could not reach Plank. Check your connection and try again.");
    }
    setPending(false);
  }

  return (
    <div className="grid gap-3">
      <Button size="lg" disabled={pending} onClick={() => void decide(true)}>
        Connect
      </Button>
      <Button size="lg" variant="outline" disabled={pending} onClick={() => void decide(false)}>
        Cancel
      </Button>
      <p role="alert" className="text-destructive empty:hidden">
        {error}
      </p>
    </div>
  );
}
