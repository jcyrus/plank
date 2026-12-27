"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import type { ActionState } from "@/lib/action";
import { useMutation } from "./use-mutation";

export interface UndoEntry {
  /** What was done, such as "WEB-3 moved to Done". */
  text: string;
  taskId?: string;
  run: () => Promise<ActionState>;
  optimistic: () => void;
}
export interface UndoNotice {
  text: string;
  /** Whether it can be undone. */
  offer: boolean;
  /** Says more than what was undone, so it stays long enough to read. */
  detail?: boolean;
}

const KEPT = 20;

/** Remembers recent changes on this screen, newest last, and takes them back one at a time. */
export function useUndo() {
  const router = useRouter();
  const { mutate, pending, error, dismiss } = useMutation();
  const entries = useRef<UndoEntry[]>([]);
  const [notice, setNotice] = useState<UndoNotice | null>(null);

  /** Call as the change is sent. The function it returns forgets the change, in case saving fails. */
  const remember = useCallback((entry: UndoEntry) => {
    entries.current = [...entries.current, entry].slice(-KEPT);
    const shown = { text: entry.text, offer: true };
    setNotice(shown);
    return () => {
      entries.current = entries.current.filter((other) => other !== entry);
      setNotice((current) => (current === shown ? null : current));
    };
  }, []);
  const hide = useCallback(() => {
    setNotice(null);
    dismiss();
  }, [dismiss]);

  /** Says something that is not a change, and leaves what can be undone alone. */
  const tell = useCallback((text: string) => setNotice({ text, offer: false }), []);

  function undo(): UndoEntry | undefined {
    const entry = entries.current.at(-1);
    if (!entry) return;
    entries.current = entries.current.slice(0, -1);
    setNotice({ text: `Undone: ${entry.text}`, offer: false });
    mutate(entry.run, {
      optimistic: entry.optimistic,
      onSuccess: ({ success }) => success && setNotice({ text: success, offer: false, detail: true }),
      explain: (message) => `Not undone: ${entry.text}. ${message}`,
      onError(state) {
        setNotice(null);
        // A refusal is final, and means this screen is out of date. If the server was not reached, the
        // change can still be undone later.
        if (state) router.refresh();
        else entries.current = [...entries.current, entry];
      },
    });
    return entry;
  }
  return { notice, error, pending, remember, undo, hide, tell };
}
