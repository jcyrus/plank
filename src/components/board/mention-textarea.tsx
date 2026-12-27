"use client";

import { type ComponentProps, type KeyboardEvent, useId, useRef, useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { Person } from "@/services/boards";

interface Props extends Omit<ComponentProps<typeof Textarea>, "value" | "onChange"> {
  value: string;
  onValueChange: (value: string) => void;
  people: Person[];
  /** Called with the person picked. Typing a name by hand notifies no one. */
  onMention: (userId: string) => void;
}

/** The "@..." being typed just before the caret, if any. */
function queryAt(text: string, caret: number): { start: number; query: string } | null {
  const match = /(?:^|[\s(])@([^@\n]{0,40})$/.exec(text.slice(0, caret));
  return match ? { start: caret - match[1]!.length - 1, query: match[1]!.toLowerCase() } : null;
}

/** People whose first or any other name starts with the lower-case query. */
export const matchPeople = (people: Person[], query: string): Person[] =>
  people
    .filter(({ name }) => {
      const lower = name.toLowerCase();
      return lower.startsWith(query) || lower.split(/\s+/).some((word) => word.startsWith(query));
    })
    .slice(0, 6);

export function MentionTextarea({ value, onValueChange, people, onMention, onKeyDown, ...props }: Props) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const typed = caret === null ? null : queryAt(value, caret);
  const matches = typed
    ? matchPeople(people, typed.query)
    : [];
  const index = Math.min(active, matches.length - 1);

  function pick({ id: userId, name }: Person) {
    if (!typed || caret === null) return;
    const end = typed.start + name.length + 2;
    onValueChange(`${value.slice(0, typed.start)}@${name} ${value.slice(caret)}`);
    onMention(userId);
    setCaret(null);
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(end, end);
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (matches.length) {
      const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      if (step) setActive((index + step + matches.length) % matches.length);
      else if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) pick(matches[index]!);
      else if (event.key === "Escape") setCaret(null);
      else return onKeyDown?.(event);
      event.preventDefault();
      // Escape closes this menu, not the task behind it.
      event.stopPropagation();
      return;
    }
    onKeyDown?.(event);
  }

  return (
    <div className="relative">
      <Textarea
        {...props}
        ref={field}
        value={value}
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-controls={matches.length ? id : undefined}
        aria-activedescendant={matches.length ? `${id}-${index}` : undefined}
        onChange={(event) => {
          onValueChange(event.target.value);
          setCaret(event.target.selectionStart);
          setActive(0);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => setCaret(null)}
      />
      <span role="status" className="sr-only">
        {matches.length > 0 && `${matches[index]!.name}, ${index + 1} of ${matches.length}. Press Enter to mention.`}
      </span>
      {matches.length > 0 && (
        <ul
          id={id}
          role="listbox"
          aria-label="People to mention"
          className="absolute z-10 mt-1 w-60 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {matches.map((person, i) => (
            <li
              key={person.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === index}
              // Keeps focus in the text, so blur does not close the menu first.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(person)}
              className={cn("cursor-pointer truncate rounded-sm px-2 py-1", i === index && "bg-accent")}
            >
              {person.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
