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

/** Like Composer, but the board adds the task at once and keeps the title in case saving fails. */
export function TaskComposer({
  value,
  onValueChange,
  onCreate,
  onClose,
}: {
  value: string;
  onValueChange: (value: string) => void;
  onCreate: (title: string) => void;
  onClose: () => void;
}) {
  return (
    <form
      className="grid gap-2 rounded-[11px] bg-card p-2.5 shadow-(--card-shadow) ring-1 ring-ring/35"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) onCreate(value.trim());
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <Input
        autoFocus
        aria-label="Task title"
        placeholder="Task title"
        maxLength={500}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        className="border-transparent bg-transparent px-1 shadow-none focus-visible:border-transparent focus-visible:ring-0 dark:bg-transparent"
      />
      <div className="flex gap-1.5">
        <Button type="submit" size="sm">
          Add task
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </form>
  );
}
