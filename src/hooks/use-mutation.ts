"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import type { ActionState } from "@/lib/action";

interface Options {
  /** Shows the expected result at once. React reverts it if the change is refused. */
  optimistic?: () => void;
  onSuccess?: (state: ActionState) => void;
  /** Gets no state if the server could not be reached. */
  onError?: (state?: ActionState) => void;
  /** Adds what failed to the message, for a change whose text is no longer on screen. */
  explain?: (error: string) => string;
}

/** Runs a server action, keeping any failure message until the next attempt. */
export function useMutation() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();

  // Actions are sent one at a time, so leaving now could drop a change that is still waiting.
  useEffect(() => {
    if (!pending) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);

  function mutate(action: () => Promise<ActionState>, { optimistic, onSuccess, onError, explain = (error) => error }: Options = {}): void {
    const fail = (message: string, state?: ActionState) => {
      setError(explain(message));
      onError?.(state);
    };
    setError(undefined);
    startTransition(async () => {
      optimistic?.();
      let state: ActionState;
      try {
        state = await action();
      } catch {
        fail("Plank could not be reached, so nothing was saved. Check your connection and try again.");
        return;
      }
      if (state.error) fail(state.error, state);
      else onSuccess?.(state);
    });
  }
  const dismiss = useCallback(() => setError(undefined), []);
  return { mutate, pending, error, dismiss };
}
