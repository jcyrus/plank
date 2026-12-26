import type { Priority } from "@/lib/roles";

/** What every source format is turned into before anything is previewed or saved. */
export interface ImportBundle {
  project: { name: string; key: string };
  /** In board order. */
  statuses: string[];
  /** Everyone assigned to at least one task, with the number of tasks. */
  people: SourcePerson[];
  tasks: SourceTask[];
  /** What the import leaves behind, as "Start dates: 12". */
  dropped: string[];
  warnings: string[];
}
export interface SourcePerson {
  id: string;
  name: string;
  email: string | null;
  tasks: number;
}
export interface SourceTask {
  /** The original key, such as WEB-42. */
  key: string;
  title: string;
  description: string;
  status: string;
  priority: Priority;
  /** Source person IDs, in the original order. */
  assignees: string[];
  dueDate: string | null;
  archived: boolean;
  createdAt: string | null;
  labels: string[];
  modules: string[];
  comments: { author: string; body: string; createdAt: string | null }[];
}

/** A problem with the file, worded for the person importing it. */
export class ImportFileError extends Error {}

export const MAX_TASKS = 10_000;

/** Picks who gets each task. Plank has one assignee, so the first person matched to a member wins. */
export function assign(
  { assignees }: Pick<SourceTask, "assignees">,
  mapping: Record<string, string | null>,
): { assigneeId: string | null; others: string[] } {
  const chosen = assignees.find((id) => mapping[id]);
  return { assigneeId: chosen ? mapping[chosen]! : null, others: assignees.filter((id) => id !== chosen) };
}

/** Matches people by email, then by full name when exactly one member has it. */
export function suggestPeople(
  people: SourcePerson[],
  members: { id: string; name: string; email: string }[],
): Record<string, string | null> {
  const tidy = (text: string) => text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  return Object.fromEntries(
    people.map(({ id, name, email }) => {
      const sameEmail = email ? members.find((member) => tidy(member.email) === tidy(email)) : undefined;
      const sameName = members.filter((member) => tidy(member.name) === tidy(name));
      return [id, sameEmail?.id ?? (sameName.length === 1 ? sameName[0]!.id : null)];
    }),
  );
}
