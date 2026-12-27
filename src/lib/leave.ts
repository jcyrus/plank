const LEAVE = "plank:leave";

/** Asks whatever is open whether in-app navigation from code may go ahead. Without an address, the page stays the same. */
export const mayLeave = (href: string = window.location.href): boolean =>
  window.dispatchEvent(new CustomEvent(LEAVE, { cancelable: true, detail: new URL(href, window.location.href) }));

/**
 * Calls `allow` with the new address before in-app navigation, by link or through `mayLeave`. Returning false stops it.
 * Browsers themselves only guard full page loads.
 */
export function onLeave(allow: (to: URL) => boolean): () => void {
  const onEvent = (event: Event) => {
    if (!allow((event as CustomEvent<URL>).detail)) event.preventDefault();
  };
  const onClick = (event: MouseEvent) => {
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (!link?.href || link.target || link.hasAttribute("download") || link.origin !== window.location.origin) return;
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || allow(new URL(link.href))) return;
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener(LEAVE, onEvent);
  // Capture, to come before the link's own handler.
  document.addEventListener("click", onClick, true);
  return () => {
    window.removeEventListener(LEAVE, onEvent);
    document.removeEventListener("click", onClick, true);
  };
}
