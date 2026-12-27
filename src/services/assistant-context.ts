import { and, asc, eq, sql } from "drizzle-orm";
import { memberships, users } from "@/lib/db/schema";
import type { WorkspaceContext } from "@/lib/db/tenant";
import type { Person } from "./boards";

/* What AI may be told about people, whether it is someone's own assistant or the chat in Plank: names, never addresses. */

/** An older name could be an address, for example on an imported comment. */
export const safeName = (name: string): string => (name.trim() && !name.includes("@") ? name : "Unnamed person");
/** Unlike listPeople, never falls back to an email address. */
export async function peopleOn({ db, workspace }: WorkspaceContext, boardId: string): Promise<Person[]> {
  const people = await db
    .select({ id: users.id, name: users.name })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.workspaceId, workspace.id), sql`app.board_person(${boardId}, ${memberships.userId})`))
    .orderBy(asc(sql`lower(${users.name})`), asc(users.id));
  return people.map(({ id, name }) => ({ id, name: safeName(name) }));
}
