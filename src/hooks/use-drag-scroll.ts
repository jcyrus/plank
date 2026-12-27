"use client";

import { type PointerEvent, useRef } from "react";

const THRESHOLD = 5;
/** What has its own use for the mouse. */
const OCCUPIED = "a, button, input, textarea, select, label, form, [contenteditable], [data-task]";

/** Whether the press is on a scrollbar, of this area or of a list inside it. */
function onScrollbar(target: Element, { clientX, clientY }: PointerEvent): boolean {
  const box = target.getBoundingClientRect();
  return clientX - box.left - target.clientLeft >= target.clientWidth || clientY - box.top - target.clientTop >= target.clientHeight;
}

/** Lets the mouse pull an area sideways by its empty space. Touch does that by itself. */
export function useDragScroll<T extends HTMLElement>() {
  const pull = useRef<{ pointerId: number; x: number; left: number; moving: boolean } | null>(null);

  function stop({ currentTarget }: PointerEvent<T>) {
    pull.current = null;
    delete currentTarget.dataset.pulling;
  }
  return {
    // Only an area with more to show offers to be pulled.
    onPointerEnter({ currentTarget }: PointerEvent<T>) {
      currentTarget.toggleAttribute("data-pullable", currentTarget.scrollWidth > currentTarget.clientWidth);
    },
    onPointerDown(event: PointerEvent<T>) {
      const { currentTarget: area, target, pointerId, clientX } = event;
      pull.current = null;
      if (event.pointerType !== "mouse" || event.button !== 0 || event.ctrlKey) return;
      // Menus and dialogs opened from inside are elsewhere on the page, but their events arrive here.
      if (!(target instanceof Element) || !area.contains(target)) return;
      if (target.closest(OCCUPIED) || onScrollbar(target, event) || area.scrollWidth <= area.clientWidth) return;
      pull.current = { pointerId, x: clientX, left: area.scrollLeft, moving: false };
    },
    onPointerMove({ currentTarget: area, pointerId, clientX, buttons }: PointerEvent<T>) {
      const current = pull.current;
      if (!current || current.pointerId !== pointerId) return;
      // The button was let go outside the window.
      if (!(buttons & 1)) {
        pull.current = null;
        return;
      }
      const distance = clientX - current.x;
      if (!current.moving) {
        if (Math.abs(distance) < THRESHOLD) return;
        current.moving = true;
        area.setPointerCapture(pointerId);
        area.dataset.pulling = "";
        window.getSelection()?.removeAllRanges();
      }
      area.scrollLeft = current.left - distance;
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onLostPointerCapture: stop,
  };
}
