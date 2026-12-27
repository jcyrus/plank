import {
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { PRIORITIES, type Priority } from "@/lib/roles";
import type { BulkChange } from "@/lib/task-change";
import { type ShownCard, useBoard } from "./board-context";
import { LabelChip, PRIORITY_NAMES } from "./task-bits";

export type MenuField = "status" | "labels" | "priority" | "assignees";

/** The choices for one field of one or more tasks. */
export function CellMenu({ field, cards, onEdit }: { field: MenuField; cards: ShownCard[]; onEdit: (change: BulkChange) => void }) {
  const { columns, people, labels } = useBoard();
  /** What all of them have, or nothing if they differ. */
  const common = <T,>(read: (card: ShownCard) => T): T | null => {
    const [first, ...rest] = cards.map(read);
    return first !== undefined && rest.every((value) => value === first) ? first : null;
  };

  if (field === "status") {
    const current = common(({ columnId }) => columnId);
    return (
      <DropdownMenuRadioGroup
        value={current}
        onValueChange={(columnId: string) => columnId !== current && onEdit({ columnId, aboveId: null, belowId: null })}
      >
        {columns.map(({ id, name }) => (
          <DropdownMenuRadioItem key={id} value={id} closeOnClick>
            <span className="truncate">{name}</span>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    );
  }
  if (field === "priority") {
    const current = common(({ priority }) => priority);
    return (
      <DropdownMenuRadioGroup value={current} onValueChange={(priority: Priority) => priority !== current && onEdit({ priority })}>
        {[...PRIORITIES].reverse().map((priority) => (
          <DropdownMenuRadioItem key={priority} value={priority} closeOnClick>
            {PRIORITY_NAMES[priority]}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    );
  }
  /** Ticked if all of them have it. If only some do, it says how many, and choosing it adds the rest. */
  const some = (count: number) =>
    count > 0 && count < cards.length && (
      <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">
        {count} of {cards.length}
      </span>
    );
  if (field === "assignees") {
    return people.map(({ id, name }) => {
      const count = cards.filter(({ assigneeIds }) => assigneeIds.includes(id)).length;
      return (
        <DropdownMenuCheckboxItem
          key={id}
          closeOnClick={false}
          checked={count === cards.length}
          onCheckedChange={(assigned) => onEdit({ userId: id, assigned })}
        >
          <span className="truncate">{name}</span>
          {some(count)}
        </DropdownMenuCheckboxItem>
      );
    });
  }
  return labels.map((label) => {
    const count = cards.filter(({ labelIds }) => labelIds.includes(label.id)).length;
    return (
      <DropdownMenuCheckboxItem
        key={label.id}
        closeOnClick={false}
        checked={count === cards.length}
        onCheckedChange={(on) => onEdit({ labelId: label.id, on })}
      >
        <LabelChip label={label} />
        {some(count)}
      </DropdownMenuCheckboxItem>
    );
  });
}
