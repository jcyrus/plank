import type { Priority } from "@/lib/roles";

/** What every source format is turned into before anything is previewed or saved. */
export interface ImportBundle {
  project: { name: string; key: string };
  /** In board order. */
  statuses: string[];
  /** Everyone assigned to at least one task, with the number of tasks. */
  people: SourcePerson[];
  tasks: SourceTask[];
  /** What `extras` holds, in the plural. */
  extras: string;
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
  /** Things that can become labels if the person wants, such as modules or issue types. */
  extras: string[];
  comments: { author: string; body: string; createdAt: string | null }[];
}

/** A problem with the file, worded for the person importing it. */
export class ImportFileError extends Error {}

export const MAX_TASKS = 10_000;

export const tooManyTasks = () =>
  new ImportFileError(`That file has more than ${MAX_TASKS.toLocaleString("en")} tasks, the most one import can hold.`);

/** Counts things that are left behind, and lists the ones that occurred. */
export function tally() {
  const counts = new Map<string, number>();
  return {
    add: (what: string, amount: number | boolean = 1) => counts.set(what, (counts.get(what) ?? 0) + Number(amount)),
    list: () => [...counts].filter(([, count]) => count > 0).map(([what, count]) => `${what}: ${count.toLocaleString("en")}`),
  };
}
export function countPeople(tasks: SourceTask[], find: (id: string) => Omit<SourcePerson, "id" | "tasks">): SourcePerson[] {
  const counts = new Map<string, number>();
  for (const id of tasks.flatMap(({ assignees }) => assignees)) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts]
    .map(([id, count]) => ({ id, ...find(id), tasks: count }))
    .sort((a, b) => b.tasks - a.tasks || a.name.localeCompare(b.name));
}

const LIMITS = {
  title: 500,
  /** Leaves room for the note naming unmatched assignees. */
  description: 95_000,
  comment: 20_000,
  comments: 5000,
  /** All comments on one task, in characters, so that a task always fits in one request. */
  thread: 600_000,
  labels: 100,
  assignees: 200,
};

/** Turns a comment too long for Plank into several, broken between lines where possible. */
function splitComment(comment: SourceTask["comments"][number]): SourceTask["comments"] {
  const parts: SourceTask["comments"] = [];
  let rest = comment.body;
  while (rest) {
    const line = rest.length > LIMITS.comment ? rest.lastIndexOf("\n", LIMITS.comment) : 0;
    const body = rest.slice(0, line > 0 ? line : LIMITS.comment);
    rest = rest.slice(body.length);
    // Comments are shown by time, so each part comes just after the one before.
    const createdAt = comment.createdAt && new Date(Date.parse(comment.createdAt) + parts.length).toISOString();
    if (body.trim()) parts.push({ ...comment, body, createdAt });
  }
  return parts;
}

/** Makes everything fit what Plank can store before the preview, so what gets shortened is listed there. */
export function fit(bundle: ImportBundle): ImportBundle {
  if (bundle.statuses.length > 200) throw new ImportFileError("That project has more than 200 statuses, too many to import.");
  if (new Set(bundle.tasks.flatMap(({ labels, extras }) => [...labels, ...extras])).size > 1000) {
    throw new ImportFileError("That project has more than 1,000 labels, too many to import.");
  }
  const counts = { "Repeated tasks": 0, "Titles shortened": 0, "Descriptions shortened": 0, "Comments over the limit": 0, "Labels over the limit": 0, "Assignees over the limit": 0 };
  const cut = (text: string, max: number, what: keyof typeof counts): string => {
    if (text.length > max) counts[what]++;
    return text.slice(0, max);
  };
  const seen = new Set<string>();
  const tasks: SourceTask[] = [];
  for (const task of bundle.tasks) {
    const key = task.key.replaceAll("\0", "");
    if (!key) throw new ImportFileError("That file has tasks without a key, so it cannot be imported.");
    if (key.length > 100) throw new ImportFileError("That file has task keys longer than 100 characters, so it cannot be imported.");
    if (seen.has(key)) {
      counts["Repeated tasks"]++;
      continue;
    }
    seen.add(key);
    let room = LIMITS.thread;
    const comments = task.comments
      .flatMap(splitComment)
      .filter(({ body }, index) => index < LIMITS.comments && (room -= body.length) >= 0);
    counts["Comments over the limit"] += task.comments.flatMap(splitComment).length - comments.length;
    counts["Labels over the limit"] += Math.max(0, task.labels.length - LIMITS.labels);
    counts["Assignees over the limit"] += Math.max(0, task.assignees.length - LIMITS.assignees);
    tasks.push({
      ...task,
      key,
      title: cut(task.title, LIMITS.title, "Titles shortened"),
      description: cut(task.description, LIMITS.description, "Descriptions shortened"),
      comments,
      labels: task.labels.slice(0, LIMITS.labels),
      assignees: task.assignees.slice(0, LIMITS.assignees),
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
