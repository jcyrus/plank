"use client";

import { ListFilterIcon } from "lucide-react";
import { type Ref, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DUE_FILTERS,
  type DueFilter,
  type Filters,
  findSaved,
  isFiltering,
  knownFilters,
  NO_FILTERS,
  sameFilters,
  type SavedFilter,
  UNASSIGNED,
} from "@/lib/filters";
import { PRIORITIES } from "@/lib/roles";
import type { Label, Person } from "@/services/boards";
import { LabelChip, PRIORITY_NAMES } from "./task-bits";

const DUE_NAMES: Record<DueFilter, string> = { overdue: "Overdue", week: "Next 7 days", none: "No due date" };
const toggle = <T,>(items: T[], item: T): T[] => (items.includes(item) ? items.filter((i) => i !== item) : [...items, item]);

interface Props {
  /** The button that opens the menu. */
  button: Ref<HTMLButtonElement>;
  saved: SavedFilter[];
  onSave: (saved: SavedFilter) => void;
  filters: Filters;
  onChange: (filters: Filters) => void;
  people: Person[];
  labels: Label[];
  userId: string;
}

export function FilterBar({ button, saved, onSave, filters, onChange, people, labels, userId }: Props) {
  const { assignees, labels: labelIds, priorities, due } = filters;
  const count = assignees.length + labelIds.length + priorities.length + (due ? 1 : 0);
  const usable = knownFilters(filters, people, labels);
  const unsaved = usable && isFiltering(usable) && !saved.some((one) => sameFilters(one.filters, usable)) ? usable : null;
  const others = people.filter(({ id }) => id !== userId);
  const person = (id: string, name: string) => (
    <DropdownMenuCheckboxItem
      key={id}
      closeOnClick={false}
      checked={assignees.includes(id)}
      onCheckedChange={() => onChange({ ...filters, assignees: toggle(assignees, id) })}
    >
      <span className="truncate">{name}</span>
    </DropdownMenuCheckboxItem>
  );
  return (
    <div className="flex items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={button}
          render={
            <Button
              variant="outline"
              size="sm"
              className={count > 0 ? "border-primary/30 bg-primary/[0.08] text-primary-text hover:bg-primary/[0.12]" : undefined}
            />
          }
        >
          <ListFilterIcon /> <span className="max-sm:sr-only">Filter</span>
          {count > 0 && (
            <>
              <span className="sr-only"> ({count})</span>
              <span
                aria-hidden
                className="ml-0.5 rounded-full bg-primary px-1.5 text-[10.5px] leading-4 font-semibold text-primary-foreground tabular-nums"
              >
                {count}
              </span>
            </>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Assignee</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-80 w-52">
              {person(userId, "Me")}
              {person(UNASSIGNED, "Unassigned")}
              {others.length > 0 && <DropdownMenuSeparator />}
              {others.map(({ id, name }) => person(id, name))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {labels.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Label</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-80 w-52">
                {labels.map((label) => (
                  <DropdownMenuCheckboxItem
                    key={label.id}
                    closeOnClick={false}
                    checked={labelIds.includes(label.id)}
                    onCheckedChange={() => onChange({ ...filters, labels: toggle(labelIds, label.id) })}
                  >
                    <LabelChip label={label} />
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Priority</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-44">
              {[...PRIORITIES].reverse().map((priority) => (
                <DropdownMenuCheckboxItem
                  key={priority}
                  closeOnClick={false}
                  checked={priorities.includes(priority)}
                  onCheckedChange={() => onChange({ ...filters, priorities: toggle(priorities, priority) })}
                >
                  {PRIORITY_NAMES[priority]}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Due</DropdownMenuLabel>
            {DUE_FILTERS.map((value) => (
              <DropdownMenuCheckboxItem
                key={value}
                closeOnClick={false}
                checked={due === value}
                onCheckedChange={(checked) => onChange({ ...filters, due: checked ? value : null })}
              >
                {DUE_NAMES[value]}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {isFiltering(filters) && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onChange(NO_FILTERS)}
        >
          Clear filters
        </Button>
      )}
      {unsaved && <SaveFilter saved={saved} onSave={(name) => onSave({ name, filters: unsaved })} />}
    </div>
  );
}

function SaveFilter({ saved, onSave }: { saved: SavedFilter[]; onSave: (name: string) => void }) {
  const [name, setName] = useState("");
  const taken = findSaved(saved, name);
  return (
    <Popover onOpenChange={(open) => open && setName("")}>
      <PopoverTrigger render={<Button variant="ghost" size="sm" />}>Save filter</PopoverTrigger>
      <PopoverContent align="end" aria-label="Save filter" className="w-72 max-w-[calc(100vw-2rem)]">
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) onSave(name.trim());
          }}
        >
          <Input
            required
            maxLength={40}
            aria-label="Filter name"
            placeholder="Name, such as My week"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="submit" size="sm" className="h-8.5">
            {taken ? "Replace" : "Save"}
          </Button>
        </form>
        <p className="mt-2 text-xs text-muted-foreground">
          {taken ? `Replaces your filter ${taken.name}.` : "Only you will see it."}
        </p>
      </PopoverContent>
    </Popover>
  );
}
