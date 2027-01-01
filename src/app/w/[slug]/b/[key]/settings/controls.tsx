"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/common/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useMutation } from "@/hooks/use-mutation";
import type { BoardSummary } from "@/services/boards";
import { deleteBoardAction, moveBoardAction } from "../../actions";

export function MoveBoard(props: { slug: string; boardId: string; isFirst: boolean; isLast: boolean }) {
  const { slug, boardId, isFirst, isLast } = props;
  const { mutate, pending, error } = useMutation();
  const move = (direction: "up" | "down") => mutate(() => moveBoardAction(slug, { boardId, direction }));
  return (
    <section
      className="grid gap-3 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)"
      aria-labelledby="order"
    >
      <h2 id="order">Place in the sidebar</h2>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={pending || isFirst} onClick={() => move("up")}>
          Move up
        </Button>
        <Button variant="outline" size="sm" disabled={pending || isLast} onClick={() => move("down")}>
          Move down
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

export function DeleteBoard({ slug, board }: { slug: string; board: BoardSummary }) {
  const [state, dispatch] = useActionState(deleteBoardAction.bind(null, slug), {});
  return (
    <section
      className="grid gap-3 rounded-2xl border border-destructive/25 bg-destructive/[0.03] p-5"
      aria-labelledby="delete"
    >
      <h2 id="delete" className="text-destructive">
        Delete this board
      </h2>
      <p className="text-[13px] text-muted-foreground">
        Deletes its tasks, comments and knowledgebase pages for everyone, archived ones included. This cannot be undone.
      </p>
      <form action={dispatch} className="grid gap-2.5">
        <input type="hidden" name="boardId" value={board.id} />
        <Label htmlFor="confirmation">Type {board.key} to confirm</Label>
        <div className="flex gap-2">
          <Input id="confirmation" name="confirmation" required autoComplete="off" className="w-32 font-mono" />
          <SubmitButton variant="destructive" className="h-8.5">
            Delete board
          </SubmitButton>
        </div>
        <FormMessage state={state} />
      </form>
    </section>
  );
}
