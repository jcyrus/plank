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

const LIMITS = {
  title: 500,
  /** Leaves room for the note naming unmatched assignees. */
  description: 95_000,
  comment: 20_000,
  comments: 5000,
  /** All comments on one task, in characters, so that a task always fits in one request. */
  thread: 600_000,
  labels: 100,
};

/** Makes everything fit what Plank can store before the preview, so what gets shortened is listed there. */
export function fit(bundle: ImportBundle): ImportBundle {
  if (bundle.statuses.length > 200) throw new ImportFileError("That project has more than 200 statuses, too many to import.");
  if (new Set(bundle.tasks.flatMap(({ labels, modules }) => [...labels, ...modules])).size > 1000) {
    throw new ImportFileError("That project has more than 1,000 labels and modules, too many to import.");
  }
  const counts = { "Repeated tasks": 0, "Titles shortened": 0, "Descriptions shortened": 0, "Comments shortened": 0, "Comments over the limit": 0, "Labels over the limit": 0 };
  const cut = (text: string, max: number, what: keyof typeof counts): string => {
    if (text.length > max) counts[what]++;
    return text.slice(0, max);
  };
  const seen = new Set<string>();
  const tasks: SourceTask[] = [];
  for (const task of bundle.tasks) {
    const key = task.key.replaceAll("\0", "");
    if (key.length > 100) throw new ImportFileError("That file has task keys longer than 100 characters, so it cannot be imported.");
    if (seen.has(key)) {
      counts["Repeated tasks"]++;
      continue;
    }
    seen.add(key);
    let room = LIMITS.thread;
    const comments = task.comments
      .map((comment) => ({ ...comment, body: cut(comment.body, LIMITS.comment, "Comments shortened") }))
      .filter(({ body }, index) => index < LIMITS.comments && (room -= body.length) >= 0);
    counts["Comments over the limit"] += task.comments.length - comments.length;
    counts["Labels over the limit"] += Math.max(0, task.labels.length - LIMITS.labels);
    tasks.push({
      ...task,
      key,
      title: cut(task.title, LIMITS.title, "Titles shortened"),
      description: cut(task.description, LIMITS.description, "Descriptions shortened"),
      comments,
      labels: task.labels.slice(0, LIMITS.labels),
    });
  }
  const changed = Object.entries(counts).flatMap(([what, count]) => (count ? `${what}: ${count.toLocaleString("en")}` : []));
  return { ...bundle, tasks, dropped: [...bundle.dropped, ...changed] };
}

/** Splits a task's people into the members they were matched to and those matched to no one. */
export function assign(
  { assignees }: Pick<SourceTask, "assignees">,
  mapping: Record<string, string | null>,
): { assigneeIds: string[]; unmatched: string[] } {
  // Two source accounts can belong to one member.
  const assigneeIds = [...new Set(assignees.flatMap((id) => mapping[id] ?? []))];
  return { assigneeIds, unmatched: assignees.filter((id) => !mapping[id]) };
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
