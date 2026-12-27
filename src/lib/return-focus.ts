/**
 * Where focus goes once a menu or panel has closed. That happens after it has faded out, and by then
 * someone may be working elsewhere. Taking focus from them would send their keys to the wrong task.
 */
export function returnFocus(target: HTMLElement | null): HTMLElement | boolean {
  const current = document.activeElement;
  const stillThere =
    !current || current === document.body || current.closest("[data-slot=dropdown-menu-content], [data-slot=sheet-content]");
  return stillThere ? (target ?? true) : false;
}
