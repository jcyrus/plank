"use client";

import { EllipsisIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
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
  const [query, setQuery] = useState("");
  const visible = new Set(labels.filter((label) => label.name.toLowerCase().includes(query.trim().toLowerCase())));
  return (
    <section className="grid gap-3" aria-labelledby="label-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="label-heading">Labels <span className="text-muted-foreground tabular-nums">{labels.length}</span></h2>
        <Input type="search" className="sm:max-w-60" aria-label="Search labels" placeholder="Search labels"
          value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="divide-y rounded-2xl border bg-card shadow-(--card-shadow)">
        <div className="grid gap-2 p-4">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              mutate(() => createLabelAction(slug, { name, color }), { onSuccess: () => { setName(""); setQuery(""); } });
            }}
          >
            <Input
              aria-label="New label name"
              placeholder="New label"
              required
              maxLength={40}
              className="min-w-40 flex-1"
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
        </div>
        {labels.length > 0 && (
          <ul className="divide-y">
            {labels.map((label) => (
              <LabelRow key={label.id} slug={slug} label={label} hidden={!visible.has(label)} />
            ))}
          </ul>
        )}
        {!visible.size && (
          <p className="p-4 text-muted-foreground" role="status">{labels.length ? "No matching labels." : "No labels yet."}</p>
        )}
      </div>
    </section>
  );
}

function LabelRow({ slug, label, hidden }: { slug: string; label: Label; hidden: boolean }) {
  const [mode, setMode] = useState<"view" | "edit" | "delete">("view");
  const { mutate, pending, error, dismiss } = useMutation();
  function close() {
    dismiss();
    setMode("view");
  }
  return (
    <li hidden={hidden} className="px-4 py-2">
      {mode === "edit" ? (
        <LabelEditor slug={slug} label={label} close={close} />
      ) : (
        <div className="flex items-center gap-3" data-accent={label.color}>
          <span aria-hidden className="size-3 shrink-0 rounded-full bg-(--flag)" />
          <span className="min-w-0 flex-1 font-medium wrap-anywhere">{label.name}</span>
          <span className="text-xs text-muted-foreground">{COLOURS[label.color]}</span>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${label.name}`} />}>
              <EllipsisIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setMode("edit")}><PencilIcon /> Edit</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => setMode("delete")}><Trash2Icon /> Delete</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      {mode === "delete" && (
        <div className="flex flex-wrap items-center gap-2 py-2">
          <span>Remove this label from every task?</span>
          <Button variant="destructive" size="sm" disabled={pending}
            onClick={() => mutate(() => deleteLabelAction(slug, { labelId: label.id }))}>
            Delete label
          </Button>
          <Button variant="ghost" size="sm" disabled={pending} onClick={close}>Keep</Button>
          {error && <p role="alert" className="text-destructive">{error}</p>}
        </div>
      )}
    </li>
  );
}

function LabelEditor({ slug, label, close }: { slug: string; label: Label; close: () => void }) {
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState(label.color);
  const { mutate, pending, error } = useMutation();
  return (
    <form className="flex flex-wrap items-center gap-2 py-1" onSubmit={(event) => {
      event.preventDefault();
      mutate(() => editLabelAction(slug, { labelId: label.id, name, color }), { onSuccess: close });
    }}>
      <Input autoFocus aria-label={`Name of ${label.name}`} required maxLength={40} className="min-w-40 flex-1"
        value={name} onChange={(event) => setName(event.target.value)} />
      <ColourSelect value={color} onChange={setColor} label={`Colour of ${label.name}`} />
      <Button type="submit" size="sm" disabled={pending}>Save</Button>
      <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={close}>Cancel</Button>
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </form>
  );
}
