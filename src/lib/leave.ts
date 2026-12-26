const LEAVE = "plank:leave";

/** Asks whatever is open whether in-app navigation may go ahead. Browsers only guard full page loads. */
export const mayLeave = (): boolean => window.dispatchEvent(new Event(LEAVE, { cancelable: true }));

/** Calls `allow` before in-app navigation. Returning false stops it. */
export function onLeave(allow: () => boolean): () => void {
  const listener = (event: Event) => {
    if (!allow()) event.preventDefault();
  };
  window.addEventListener(LEAVE, listener);
  return () => window.removeEventListener(LEAVE, listener);
}
