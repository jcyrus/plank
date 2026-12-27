"use client";
import { useState } from "react";
import { deleteColumnAction } from "@/app/w/[slug]/b/actions";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useMutation } from "@/hooks/use-mutation";
import type { BoardColumn } from "@/services/boards";
export function DeleteColumn({
  slug,
  column,
  destinations,
  open,
  onOpenChange,
}: {
  slug: string;
  column: BoardColumn;
  destinations: BoardColumn[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { mutate, pending, error } = useMutation();
  const [chosen, setChosen] = useState<string>();
  const destinationId = destinations.find(({ id }) => id === chosen)?.id ?? destinations[0]?.id ?? null;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {column.name}?</AlertDialogTitle>
          <AlertDialogDescription>Its tasks are kept, including archived ones.</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor={`destination-${column.id}`}>Move its tasks to</Label>
          <NativeSelect
            id={`destination-${column.id}`}
            value={destinationId ?? ""}
            onChange={(event) => setChosen(event.target.value)}
          >
            {destinations.map(({ id, name }) => (
              <NativeSelectOption key={id} value={id}>
                {name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              mutate(() => deleteColumnAction(slug, { columnId: column.id, destinationId }), {
                onSuccess: () => onOpenChange(false),
              })
            }
          >
            Delete column
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
