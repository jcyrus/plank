"use client";

import { type Editor, Extension, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { Suggestion } from "@tiptap/suggestion";
import { useId, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

export interface Choice {
  id: string;
  label: string;
  pick: (editor: Editor, range: Range) => void;
}
interface Open {
  label: string;
  choices: Choice[];
  index: number;
  top: number;
  left: number;
  choose: (choice: Choice) => void;
}

/** What the open menu shows. It lives outside React because the editor's plugins drive it. */
export class SuggestionStore {
  private state: Open | null = null;
  private listeners = new Set<() => void>();
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  readonly get = (): Open | null => this.state;
  set(next: Open | null): void {
    this.state = next;
    this.listeners.forEach((listener) => listener());
  }
}

const WIDTH = 240;

/** Opens a menu when `char` is typed. */
export function suggest(
  store: SuggestionStore,
  { name, label, char, startOfLine = false, allowSpaces = false, find }: {
    name: string;
    label: string;
    char: string;
    startOfLine?: boolean;
    allowSpaces?: boolean;
    find: (query: string) => Choice[];
  },
) {
  return Extension.create({
    name,
    addProseMirrorPlugins() {
      const { editor } = this;
      return [
        Suggestion<Choice, Choice>({
          editor,
          char,
          startOfLine,
          allowSpaces,
          allowedPrefixes: [" ", "("],
          pluginKey: new PluginKey(name),
          allow: () => !editor.isActive("codeBlock") && !editor.isActive("code"),
          items: ({ query }) => find(query.toLowerCase()),
          command: ({ editor, range, props }) => props.pick(editor, range),
          render: () => {
            const show = (props: { items: Choice[]; clientRect?: (() => DOMRect | null) | null; command: (choice: Choice) => void }) => {
              const caret = props.clientRect?.();
              const frame = editor.view.dom.parentElement?.getBoundingClientRect();
              if (!props.items.length || !caret || !frame) return store.set(null);
              store.set({
                label,
                choices: props.items,
                index: 0,
                top: caret.bottom - frame.top + 4,
                left: Math.max(0, Math.min(caret.left - frame.left, frame.width - WIDTH)),
                choose: props.command,
              });
            };
            return {
              onStart: show,
              onUpdate: show,
              onExit: () => store.set(null),
              onKeyDown: ({ event }) => {
                const open = store.get();
                if (!open) return false;
                const { choices, index } = open;
                const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
                if (step) store.set({ ...open, index: (index + step + choices.length) % choices.length });
                else if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) open.choose(choices[index]!);
                // Escape closes this menu, not the task behind it.
                else if (event.key === "Escape") event.stopPropagation();
                else return false;
                return true;
              },
            };
          },
        }),
      ];
    },
  });
}

export function SuggestionMenu({ store }: { store: SuggestionStore }) {
  const id = useId();
  const open = useSyncExternalStore(store.subscribe, store.get, () => null);
  return (
    <>
      <span role="status" className="sr-only">
        {open && `${open.choices[open.index]!.label}, ${open.index + 1} of ${open.choices.length}. Press Enter to choose.`}
      </span>
      {open && (
        <ul
          // Brings a menu opened near the bottom of the panel into view.
          ref={(list) => list?.scrollIntoView({ block: "nearest" })}
          role="listbox"
          aria-label={open.label}
          style={{ top: open.top, left: open.left, width: WIDTH }}
          className="glass-floating absolute z-10 rounded-[12px] p-1 text-popover-foreground"
        >
          {open.choices.map((choice, index) => (
            <li
              key={choice.id}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === open.index}
              // Keeps focus in the text, so the menu is not closed first.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => open.choose(choice)}
              className={cn("cursor-pointer truncate rounded-[7px] px-2 py-1.5 text-[13px] transition-colors hover:bg-accent", index === open.index && "bg-primary/10 text-foreground dark:bg-primary/20")}
            >
              {choice.label}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
