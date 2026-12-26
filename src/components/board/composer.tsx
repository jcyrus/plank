"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMutation } from "@/hooks/use-mutation";
import type { ActionState } from "@/lib/action";

/** A one-line form that stays open, so several items can be added in a row. */
export function Composer({
  label,
  submit,
  action,
  onClose,
}: {
  label: string;
  submit: string;
  action: (value: string) => Promise<ActionState>;
  onClose: () => void;
}) {
  const [value, setValue] = useState("");
  const { mutate, pending, error } = useMutation();
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim() && !pending) mutate(() => action(value), { onSuccess: () => setValue("") });
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <Input
        autoFocus
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className="bg-background"
      />
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-1.5">
        <Button type="submit" size="sm" disabled={pending}>
          {submit}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </form>
  );
}
