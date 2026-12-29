import type { WorkspaceContext } from "@/lib/db/tenant";
import { listPeople, type Person } from "./boards";

/* What AI may be told about people, whether it is someone's own assistant or the chat in Plank: names, never addresses. */

/** An older name could be an address, for example on an imported comment. */
export const safeName = (name: string): string => (name.trim() && !name.includes("@") ? name : "Unnamed person");
/** Include board guests while masking email fallbacks before returning names to AI. */
export async function peopleOn(ctx: WorkspaceContext, boardId: string): Promise<Person[]> {
  const people = await listPeople(ctx, boardId);
  return people.map(({ id, name }) => ({ id, name: safeName(name) }));
}
