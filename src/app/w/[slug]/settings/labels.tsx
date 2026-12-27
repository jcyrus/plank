"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useMutation } from "@/hooks/use-mutation";
import { ACCENTS, type Accent } from "@/lib/roles";
import type { Label } from "@/services/boards";
import { createLabelAction, deleteLabelAction, editLabelAction } from "../b/actions";

const COLOURS: Record<Accent, string> = {
  harbor: "Blue",
  kelp: "Green",
  signal: "Red",
  brass: "Gold",
  plum: "Plum",
  slate: "Grey",
};

function ColourSelect({ value, onChange, label }: { value: Accent; onChange: (value: Accent) => void; label: string }) {
  return (
    <span data-accent={value} className="flex items-center gap-2">
      <span aria-hidden className="size-3 shrink-0 rounded-full bg-(--flag) ring-1 ring-black/10 dark:ring-white/15" />
      <NativeSelect aria-label={label} value={value} onChange={(e) => onChange(e.target.value as Accent)}>
        {ACCENTS.map((accent) => (
          <NativeSelectOption key={accent} value={accent}>
            {COLOURS[accent]}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </span>
  );
}

export function LabelSettings({ slug, labels }: { slug: string; labels: Label[] }) {
  const { mutate, pending, error } = useMutation();
  const [name, setName] = useState("");
  const [color, setColor] = useState<Accent>("harbor");
  return (
    <section
      className="grid gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)"
      aria-labelledby="labels"
    >
      <h2 id="labels">Labels</h2>
      {labels.length > 0 && (
        <ul className="divide-y divide-border/60 rounded-xl border border-border/75 bg-column/35">
          {labels.map((label) => (
            <LabelRow key={`${label.id}-${label.name}-${label.color}`} slug={slug} label={label} />
          ))}
        </ul>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          mutate(() => createLabelAction(slug, { name, color }), { onSuccess: () => setName("") });
        }}
      >
        <Input
          aria-label="New label name"
          placeholder="New label"
          required
          maxLength={40}
          className="w-44"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <ColourSelect value={color} onChange={setColor} label="New label colour" />
        <Button type="submit" className="h-8.5" disabled={pending}>
          Add label
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

function LabelRow({ slug, label }: { slug: string; label: Label }) {
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState(label.color);
  const [confirming, setConfirming] = useState(false);
  const { mutate, pending, error } = useMutation();
  const changed = name.trim() !== label.name || color !== label.color;
  return (
    <li className="grid gap-1.5 px-3 py-2.5">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          mutate(() => editLabelAction(slug, { labelId: label.id, name, color }));
        }}
      >
        <Input
          aria-label={`Name of ${label.name}`}
          required
          maxLength={40}
          className="w-44"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <ColourSelect value={color} onChange={setColor} label={`Colour of ${label.name}`} />
        {changed ? (
          <Button type="submit" size="sm" disabled={pending}>
            Save
          </Button>
        ) : (
          <Button type="button" variant="ghost" size="sm" aria-label={`Delete ${label.name}`} onClick={() => setConfirming(true)}>
            Delete
          </Button>
        )}
      </form>
      {confirming && !changed && (
        <div className="flex items-center gap-2">
          <span>Remove this label from every task?</span>
          <Button
            variant="destructive"
            size="xs"
            disabled={pending}
            onClick={() => mutate(() => deleteLabelAction(slug, { labelId: label.id }))}
          >
            Delete label
          </Button>
          <Button variant="ghost" size="xs" onClick={() => setConfirming(false)}>
            Keep
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}
