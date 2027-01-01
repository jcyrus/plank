"use client";

import { PlusIcon, XIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { addColumnAction, saveColumnAction } from "@/app/w/[slug]/b/[key]/docs/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useMutation } from "@/hooks/use-mutation";
import { COLUMN_TYPES, type ColumnType, MAX_OPTIONS, type TableColumn, TYPE_NAMES } from "@/lib/page-table";

interface Props {
  slug: string;
  pageId: string;
  /** Leave out to add a column. */
  column?: TableColumn;
  open: boolean;
  onClose: () => void;
}

/** Give it a new key each time it opens, so that it starts afresh. */
export function ColumnDialog({ slug, pageId, column, open, onClose }: Props) {
  const id = useId();
  const { mutate, pending, error } = useMutation();
  const [name, setName] = useState(column?.name ?? "");
  const [type, setType] = useState<ColumnType>(column?.type ?? "text");
  /** New choices have no ID until they are saved. */
  const [options, setOptions] = useState<{ key: string; id?: string; name: string }[]>(
    () => column?.options.map((option) => ({ ...option, key: option.id })) ?? [],
  );
  const added = useRef(0);
  /** The column as it was when this opened. A colleague may change it meanwhile. */
  const [original] = useState(column);
  const removed = (original?.options ?? []).filter((option) => !options.some((kept) => kept.id === option.id)).map((option) => option.id);

  function addOption(): void {
    added.current += 1;
    setOptions([...options, { key: `new-${added.current}`, name: "" }]);
  }
  function submit(): void {
    // A new choice left blank was never meant.
    const wanted = options.filter((option) => option.id || option.name.trim());
    // What was left alone here keeps whatever a colleague has called it since.
    const nameOf = (option: { id?: string; name: string }) =>
      original?.options.find(({ id }) => id === option.id)?.name === option.name ? (column?.options.find(({ id }) => id === option.id)?.name ?? option.name) : option.name;
    mutate(
      () =>
        column
          ? saveColumnAction(slug, { pageId, columnId: column.id, name: name === original?.name ? column.name : name, options: wanted.map((option) => ({ id: option.id, name: nameOf(option) })), removed })
          : addColumnAction(slug, { pageId, name, type, options: type === "select" ? wanted.map((option) => option.name) : [] }),
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogTitle>{column ? "Edit column" : "Add column"}</DialogTitle>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-name`}>Name</Label>
            <Input id={`${id}-name`} required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          {column ? (
            <p className="text-[12.5px] text-muted-foreground">Type: {TYPE_NAMES[type]}. A column keeps the type it was made with.</p>
          ) : (
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-type`}>Type</Label>
              <NativeSelect id={`${id}-type`} className="w-full" value={type} onChange={(event) => setType(event.target.value as ColumnType)}>
                {COLUMN_TYPES.map((one) => (
                  <NativeSelectOption key={one} value={one}>
                    {TYPE_NAMES[one]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <p className="text-xs text-muted-foreground">This cannot be changed later.</p>
            </div>
          )}
          {type === "select" && (
            <fieldset className="grid gap-1.5">
              <legend className="mb-1.5 text-[13px] font-medium">Choices</legend>
              <div className="plank-scroll -m-1 grid max-h-56 gap-1.5 overflow-y-auto p-1">
                {options.map((option, index) => (
                  <div key={option.key} className="flex items-center gap-1">
                    <Input
                      aria-label={`Choice ${index + 1}`}
                      autoFocus={!option.id}
                      maxLength={60}
                      value={option.name}
                      onChange={(event) => setOptions(options.map((other) => (other === option ? { ...option, name: event.target.value } : other)))}
                      onKeyDown={(event) => {
                        // Typing a list: Enter goes on to the next one.
                        if (event.key !== "Enter" || index !== options.length - 1 || !option.name.trim() || options.length >= MAX_OPTIONS) return;
                        event.preventDefault();
                        addOption();
                      }}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${option.name || `choice ${index + 1}`}`}
                      onClick={() => setOptions(options.filter((other) => other !== option))}
                    >
                      <XIcon />
                    </Button>
                  </div>
                ))}
              </div>
              <Button type="button" variant="ghost" size="sm" className="justify-self-start text-muted-foreground" disabled={options.length >= MAX_OPTIONS} onClick={addOption}>
                <PlusIcon /> Add choice
              </Button>
              {removed.length > 0 && <p role="status">Cells that hold a removed choice will become empty.</p>}
            </fieldset>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" className="justify-self-end" disabled={pending || !name.trim()}>
            {column ? "Save column" : "Add column"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
