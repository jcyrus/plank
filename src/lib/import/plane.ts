import { z } from "zod";
import { PRIORITIES, type Priority } from "@/lib/roles";
import { fit, type ImportBundle, ImportFileError, MAX_TASKS, type SourcePerson, type SourceTask } from "./bundle";

const text = z.string().nullish().transform((value) => value ?? "");
const names = z.array(z.string()).nullish().transform((value) => value ?? []);
const objects = z.array(z.unknown()).nullish().transform((value) => value?.length ?? 0);
const links = z.array(z.object({ url: z.string(), title: text })).nullish().transform((value) => value ?? []);

/** Workspace settings > Exports > JSON. It has no descriptions and names people without their email. */
const exportedRow = z.object({
  project_name: text,
  project_identifier: z.string(),
  sequence_id: z.int().positive(),
  name: text,
  state_name: text,
  priority: text,
  assignees: names,
  parent: text,
  start_date: text,
  target_date: text,
  completed_at: text,
  created_at: text,
  archived_at: text,
  estimate: z.unknown().optional(),
  labels: names,
  cycles: names,
  modules: names,
  links,
  relations: objects,
  comments: z
    .array(z.object({ comment: text, created_by: text, created_at: text }))
    .nullish()
    .transform((value) => value ?? []),
  attachment_count: z.number().nullish(),
  is_draft: z.boolean().nullish(),
});

/** What `pnpm plank:export-plane` saves from Plane's API. */
const apiFile = z.object({
  project: z.object({ name: z.string(), identifier: z.string() }),
  states: z.array(z.object({ id: z.string(), name: z.string(), group: text, sequence: z.number() })),
  labels: z.array(z.object({ id: z.string(), name: z.string() })),
  members: z.array(z.object({ id: z.string(), first_name: text, last_name: text, display_name: text, email: text })),
  issues: z.array(
    z.object({
      id: z.string(),
      sequence_id: z.int().positive(),
      sort_order: z.number().nullish(),
      name: text,
      description_html: text,
      state: text,
      priority: text,
      assignees: names,
      labels: names,
      parent: text,
      start_date: text,
      target_date: text,
      created_at: text,
      archived_at: text,
      estimate_point: z.unknown().optional(),
      is_draft: z.boolean().nullish(),
    }),
  ),
  comments: z.record(z.string(), z.array(z.object({ comment_html: text, actor: text, created_by: text, created_at: text }))),
  links: z.record(z.string(), links),
});

const NO_STATUS = "No status";
// Done goes last, because Plank treats a board's last column as finished work.
const GROUPS = ["backlog", "unstarted", "started", "cancelled", "completed"];
const USUAL_ORDER = ["backlog", "todo", "to do", "in progress", "in review", "cancelled", "canceled", "done", "completed"];

const priority = (value: string): Priority => PRIORITIES.find((known) => known === value) ?? "none";
const dueDate = (value: string): string | null => /^\d{4}-\d{2}-\d{2}/.exec(value)?.[0] ?? null;
function timestamp(value: string): string | null {
  // Comment times in the export have no zone. They are UTC.
  const date = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? `${value.replace(" ", "T")}Z` : value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
const listLinks = (all: { url: string; title: string }[]): string => {
  const usable = all.filter(({ url }) => /^https?:\/\//.test(url));
  if (!usable.length) return "";
  const label = (title: string) => title.replace(/[[\]\\]/g, "\\$&").replace(/\s+/g, " ");
  return `**Links**\n\n${usable.map(({ url, title }) => `- [${label(title || url)}](${encodeURI(decodeSafe(url)).replaceAll("(", "%28").replaceAll(")", "%29")})`).join("\n")}`;
};
function decodeSafe(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}
const paragraphs = (...parts: string[]): string => parts.filter(Boolean).join("\n\n");

/** Looks up a list by an ID from the file, which could be any text, even "__proto__". */
const own = <T>(lists: Record<string, T[]>, id: string): T[] => (Object.hasOwn(lists, id) ? lists[id]! : []);

/** Counts things that are left behind, and lists the ones that occurred. */
function tally() {
  const counts = new Map<string, number>();
  return {
    add: (what: string, amount: number | boolean = 1) => counts.set(what, (counts.get(what) ?? 0) + Number(amount)),
    list: () => [...counts].filter(([, count]) => count > 0).map(([what, count]) => `${what}: ${count.toLocaleString("en")}`),
  };
}
function countPeople(tasks: SourceTask[], find: (id: string) => Omit<SourcePerson, "id" | "tasks">): SourcePerson[] {
  const counts = new Map<string, number>();
  for (const id of tasks.flatMap(({ assignees }) => assignees)) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts]
    .map(([id, count]) => ({ id, ...find(id), tasks: count }))
    .sort((a, b) => b.tasks - a.tasks || a.name.localeCompare(b.name));
}

function fromExport(rows: z.output<typeof exportedRow>[]): ImportBundle {
  const dropped = tally();
  const kept = rows.filter(({ is_draft }) => !is_draft);
  dropped.add("Drafts", rows.length - kept.length);
  const tasks = kept
    .sort((a, b) => a.sequence_id - b.sequence_id)
    .map((row): SourceTask => {
      dropped.add("Links to a parent task", Boolean(row.parent));
      dropped.add("Start dates", Boolean(row.start_date));
      dropped.add("Estimates", Boolean(row.estimate));
      dropped.add("Cycle entries", row.cycles.length);
      dropped.add("Relations between tasks", row.relations);
      dropped.add("Attached files", row.attachment_count ?? 0);
      return {
        key: `${row.project_identifier}-${row.sequence_id}`,
        title: row.name,
        description: listLinks(row.links),
        status: row.state_name || NO_STATUS,
        priority: priority(row.priority),
        assignees: [...new Set(row.assignees.map((name) => name.trim()).filter(Boolean))],
        dueDate: dueDate(row.target_date),
        archived: Boolean(row.archived_at),
        createdAt: timestamp(row.created_at),
        labels: row.labels,
        modules: row.modules,
        comments: row.comments
          .map((comment) => ({ author: comment.created_by.trim(), body: comment.comment, createdAt: timestamp(comment.created_at) }))
          .filter(({ body }) => body.trim()),
      };
    });
  const place = (status: string) => {
    const index = USUAL_ORDER.indexOf(status.toLowerCase());
    // Unfamiliar statuses go in the middle, before cancelled and done.
    return index < 0 ? USUAL_ORDER.indexOf("in review") : index;
  };
  return {
    project: { name: rows[0]!.project_name || rows[0]!.project_identifier, key: rows[0]!.project_identifier },
    statuses: [...new Set(tasks.map(({ status }) => status))].sort((a, b) => place(a) - place(b)),
    people: countPeople(tasks, (id) => ({ name: id, email: null })),
    tasks,
    dropped: dropped.list(),
    warnings: [
      "Plane's own export leaves out task descriptions. To keep them, make the file with the export command in Plank's README instead.",
    ],
  };
}

async function fromApi(file: z.output<typeof apiFile>, onProgress?: (done: number) => void): Promise<ImportBundle> {
  const { toMarkdown } = await import("./html");
  const dropped = tally();
  const people = new Map(
    file.members.map(({ id, first_name, last_name, display_name, email }) => [
      id,
      { name: `${first_name} ${last_name}`.trim() || display_name || email || "Unnamed person", email: email || null },
    ]),
  );
  const states = new Map(file.states.map(({ id, name }) => [id, name]));
  const labels = new Map(file.labels.map(({ id, name }) => [id, name]));
  const convert = (html: string) => {
    const { text, images } = toMarkdown(html, (id) => people.get(id)?.name);
    dropped.add("Uploaded images", images);
    return text;
  };
  const issues = file.issues
    .filter(({ is_draft }) => !is_draft)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.sequence_id - b.sequence_id);
  dropped.add("Drafts", file.issues.length - issues.length);

  const tasks: SourceTask[] = [];
  for (const issue of issues) {
    dropped.add("Links to a parent task", Boolean(issue.parent));
    dropped.add("Start dates", Boolean(issue.start_date));
    dropped.add("Estimates", Boolean(issue.estimate_point));
    tasks.push({
      key: `${file.project.identifier}-${issue.sequence_id}`,
      title: issue.name,
      description: paragraphs(convert(issue.description_html), listLinks(own(file.links, issue.id))),
      status: states.get(issue.state) ?? NO_STATUS,
      priority: priority(issue.priority),
      assignees: [...new Set(issue.assignees)],
      dueDate: dueDate(issue.target_date),
      archived: Boolean(issue.archived_at),
      createdAt: timestamp(issue.created_at),
      labels: issue.labels.flatMap((id) => labels.get(id) ?? []),
      modules: [],
      comments: own(file.comments, issue.id)
        .map((comment) => ({
          author: people.get(comment.actor || comment.created_by)?.name ?? "",
          body: convert(comment.comment_html),
          createdAt: timestamp(comment.created_at),
        }))
        .filter(({ body }) => body)
        .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "")),
    });
    if (tasks.length % 50 === 0) {
      onProgress?.(tasks.length);
      // Lets the page draw while a large file is converted.
      await new Promise((resolve) => setTimeout(resolve));
    }
  }
  const used = new Set(tasks.map(({ status }) => status));
  const order = [...file.states]
    .sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.sequence - b.sequence)
    .map(({ name }) => name);
  return {
    project: { name: file.project.name, key: file.project.identifier },
    statuses: [...new Set([...(used.has(NO_STATUS) ? [NO_STATUS] : []), ...order.filter((name) => used.has(name))])],
    people: countPeople(tasks, (id) => people.get(id) ?? { name: `Former member ${id.slice(0, 4)}`, email: null }),
    tasks,
    dropped: [...dropped.list(), "Attached files, cycles, modules and relations, which this file does not include"],
    warnings: [],
  };
}

/** Reads either Plane format. An export of several projects gives one bundle for each. */
export async function readPlane(content: string, onProgress?: (done: number) => void): Promise<ImportBundle[]> {
  if (!content.trim()) throw new ImportFileError("That file is empty. If it is still being exported, wait for that to finish.");
  let json: unknown;
  try {
    json = JSON.parse(content.replace(/^\uFEFF/, ""));
  } catch {
    throw new ImportFileError("That file is not valid JSON. Choose the .json file Plane exported, unzipped.");
  }
  const count = Array.isArray(json) ? json.length : ((json as { issues?: unknown[] } | null)?.issues?.length ?? 0);
  if (count > MAX_TASKS) throw new ImportFileError(`That file has more than ${MAX_TASKS.toLocaleString("en")} tasks, the most one import can hold.`);

  if (Array.isArray(json)) {
    if (!json.length) throw new ImportFileError("That export has no tasks in it.");
    const rows = z.array(exportedRow).safeParse(json);
    if (!rows.success) throw new ImportFileError("That JSON does not look like a Plane export.");
    const projects = Map.groupBy(rows.data, ({ project_identifier }) => project_identifier);
    return [...projects.values()].map(fromExport).map(fit);
  }
  const file = apiFile.safeParse(json);
  if (!file.success) throw new ImportFileError("That JSON does not look like a Plane export.");
  if (!file.data.issues.length) throw new ImportFileError("That export has no tasks in it.");
  return [fit(await fromApi(file.data, onProgress))];
}
