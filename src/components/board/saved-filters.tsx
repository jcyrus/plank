import { Trash2Icon } from "lucide-react";
import { type Filters, knownFilters, NO_FILTERS, sameFilters, type SavedFilter } from "@/lib/filters";
import { cn } from "@/lib/utils";
import type { Label, Person } from "@/services/boards";

interface Props {
  saved: SavedFilter[];
  filters: Filters;
  people: Person[];
  labels: Label[];
  onChange: (filters: Filters) => void;
  onDelete: (saved: SavedFilter) => void;
}

/** One button for each saved filter. The one in use can be deleted, and pressing it again clears it. */
export function SavedFilters({ saved, filters, people, labels, onChange, onDelete }: Props) {
  if (!saved.length) return null;
  return (
    // The padding leaves room for focus rings, which scrolling would cut off.
    <div role="group" aria-label="Saved filters" className="-m-1 flex shrink-0 gap-1.5 overflow-x-auto p-1 [scrollbar-width:none]">
      {saved.map((one) => {
        const usable = knownFilters(one.filters, people, labels);
        const active = usable !== null && sameFilters(usable, filters);
        return (
          <span
            key={one.name}
            className={cn(
              "flex h-7 shrink-0 items-center rounded-full border text-[12px] transition-colors max-md:h-9",
              active
                ? "border-primary/35 bg-primary/10 text-primary-text"
                : usable && "bg-card shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:bg-secondary/70 dark:bg-white/[0.04]",
            )}
          >
            <button
              type="button"
              aria-pressed={active}
              disabled={!usable}
              title={usable ? undefined : "What it looks for has been deleted"}
              onClick={() => usable && onChange(active ? NO_FILTERS : usable)}
              className={cn(
                "h-full max-w-56 truncate rounded-full px-3 focus-visible:outline-2 focus-visible:outline-ring disabled:text-muted-foreground disabled:line-through",
                active && "font-medium",
                (active || !usable) && "pr-1.5",
              )}
            >
              {one.name}
            </button>
            {(active || !usable) && (
              <button
                type="button"
                aria-label={`Delete the saved filter ${one.name}`}
                title="Delete this saved filter"
                onClick={() => onDelete(one)}
                className="mr-1 grid size-5 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring max-md:size-7"
              >
                <Trash2Icon aria-hidden className="size-3" />
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}
