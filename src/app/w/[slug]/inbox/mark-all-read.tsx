"use client";

import { Button } from "@/components/ui/button";
import { useMutation } from "@/hooks/use-mutation";
import { markReadAction } from "./actions";

export function MarkAllRead({ slug }: { slug: string }) {
  const { mutate, pending, error } = useMutation();
  return (
    <span className="flex items-center gap-3">
      {error && (
        <span role="alert" className="text-destructive">
          {error}
        </span>
      )}
      <Button variant="outline" size="sm" disabled={pending} onClick={() => mutate(() => markReadAction(slug, {}))}>
        Mark all read
      </Button>
    </span>
  );
}
