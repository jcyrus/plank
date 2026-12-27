import { ArchiveIcon, CalendarIcon, ChartNoAxesColumnIncreasingIcon, CircleDotIcon, TagIcon, UserPlusIcon, XIcon } from "lucide-react";
import { type Ref, useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { BulkChange } from "@/lib/task-change";
import { type ShownCard, useBoard } from "./board-context";
import { CellMenu, type MenuField } from "./cell-menu";

const MENUS: { field: MenuField; name: string; Icon: typeof TagIcon }[] = [
  { field: "status", name: "Status", Icon: CircleDotIcon },
  { field: "assignees", name: "Assign", Icon: UserPlusIcon },
  { field: "labels", name: "Labels", Icon: TagIcon },
  { field: "priority", name: "Priority", Icon: ChartNoAxesColumnIncreasingIcon },
];

interface Props {
  ref: Ref<HTMLDivElement>;
  cards: ShownCard[];
  onEdit: (change: BulkChange) => void;
  onArchive: () => void;
  onClear: () => void;
}

/** What can be done to the selected tasks. Sits over the end of the list, where the undo notice makes room for it. */
export function BulkBar({ ref, cards, onEdit, onArchive, onClear }: Props) {
  const { labels } = useBoard();
  return (
    <div
      className="pointer-events-none fixed right-4 bottom-4 left-[14.75rem] z-30 flex justify-center transition-[left] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] group-data-[sidebar-collapsed]/shell:left-0 max-md:hidden"
      data-bulk-bar
    >
      <div
        ref={ref}
        role="toolbar"
        aria-label="Selected tasks"
        onKeyDown={(event) => {
          // Keys pressed in an open menu arrive here too, though it is elsewhere on the page.
          if (event.key !== "Escape" || !event.currentTarget.contains(event.target as Node)) return;
          event.preventDefault();
          onClear();
        }}
        className="glass-floating pointer-events-auto flex animate-in items-center gap-0.5 rounded-2xl p-1.5 text-popover-foreground duration-150 fade-in-0 slide-in-from-bottom-2"
      >
        <span className="mr-1 border-r border-border/80 pr-3 pl-2.5 text-[13px] font-semibold whitespace-nowrap tabular-nums">
          {cards.length} selected
        </span>
        {MENUS.filter(({ field }) => field !== "labels" || labels.length).map(({ field, name, Icon }) => (
          <DropdownMenu key={field}>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}>
              <Icon className="max-lg:hidden" /> {name}
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" sideOffset={8} className="max-h-72 w-52">
              <CellMenu field={field} cards={cards} onEdit={onEdit} />
            </DropdownMenuContent>
          </DropdownMenu>
        ))}
        <DueDates onEdit={onEdit} />
        <Button variant="ghost" size="sm" onClick={onArchive}>
          <ArchiveIcon className="max-lg:hidden" /> Archive
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Clear the selection" title="Clear the selection (Esc)" onClick={onClear}>
          <XIcon />
        </Button>
      </div>
    </div>
  );
}

function DueDates({ onEdit }: { onEdit: (change: BulkChange) => void }) {
  const [open, setOpen] = useState(false);
  function set(dueDate: string | null) {
    setOpen(false);
    onEdit({ dueDate });
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="sm" />}>
        <CalendarIcon className="max-lg:hidden" /> Due date
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={8} aria-label="Due date">
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            set(String(new FormData(event.currentTarget).get("dueDate")));
          }}
        >
          <Input name="dueDate" type="date" required min="2000-01-01" max="2999-12-31" aria-label="Due date for the selected tasks" className="w-36" />
          <Button type="submit" size="sm">
            Set
          </Button>
          <Button variant="ghost" size="sm" onClick={() => set(null)}>
            Clear dates
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
