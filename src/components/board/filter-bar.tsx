"use client";

import { ListFilterIcon } from "lucide-react";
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
import { DUE_FILTERS, type DueFilter, type Filters, isFiltering, UNASSIGNED } from "@/lib/filters";
import { PRIORITIES } from "@/lib/roles";
import type { Label, Person } from "@/services/boards";
import { LabelChip, PRIORITY_NAMES } from "./task-bits";

const DUE_NAMES: Record<DueFilter, string> = { overdue: "Overdue", week: "Next 7 days", none: "No due date" };
const toggle = <T,>(items: T[], item: T): T[] => (items.includes(item) ? items.filter((i) => i !== item) : [...items, item]);

interface Props {
  filters: Filters;
  onChange: (filters: Filters) => void;
  people: Person[];
  labels: Label[];
  userId: string;
}

export function FilterBar({ filters, onChange, people, labels, userId }: Props) {
  const { assignees, labels: labelIds, priorities, due } = filters;
  const count = assignees.length + labelIds.length + priorities.length + (due ? 1 : 0);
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
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
          <ListFilterIcon /> Filter{count > 0 && ` (${count})`}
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
          onClick={() => onChange({ assignees: [], labels: [], priorities: [], due: null })}
        >
          Clear filters
        </Button>
      )}
    </div>
  );
}
