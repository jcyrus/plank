let opener: (() => void) | null = null;

/** Lets search open the chat of the board on screen. Returns how to take it back. */
export function offerChat(open: () => void): () => void {
  opener = open;
  return () => {
    if (opener === open) opener = null;
  };
}
export const chatOffered = (): boolean => opener !== null;
export const openChat = (): void => opener?.();
