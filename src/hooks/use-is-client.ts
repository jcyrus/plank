"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => undefined;

/** False while server-rendered markup is showing, so time zones never cause a mismatch. */
export const useIsClient = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
