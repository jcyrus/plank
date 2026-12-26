import type { Priority } from "@/lib/roles";
import { countPeople, fit, type ImportBundle, ImportFileError, MAX_TASKS, type SourceTask, tally, tooManyTasks } from "./bundle";
import { parseCsv } from "./csv";
import { wikiToMarkdown } from "./jira-wiki";

const PRIORITIES: Record<string, Priority> = {
  blocker: "urgent", critical: "urgent", highest: "urgent", urgent: "urgent",
  high: "high", major: "high",
  medium: "medium", normal: "medium",
  low: "low", lowest: "low", minor: "low", trivial: "low",
};
const CATEGORIES = ["to do", "in progress", "done"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Columns that become part of a task, or only repeat or describe another column. */
const USED = new Set([
  "summary", "issue key", "issue id", "issue type", "status", "status category", "status category changed", "priority",
  "assignee", "labels", "description", "comment", "comments", "created", "due date", "last viewed",
  "resolved", "parent", "parent id", "parent summary", "parent key", "work ratio", "security level", "creator", "votes", "updated", "time spent",
  "custom field (rank)", "custom field ([chart] date of first response)", "custom field ([chart] time in status)",
]);
const NAMES: Record<string, string> = {
  attachment: "Attached files",
  "log work": "Time entries",
  "original estimate": "Time estimates",
  "remaining estimate": "Remaining time estimates",
  resolution: "Resolutions",
  reporter: "Reporters",
  watchers: "Watchers",
};

/** Works out how a file writes its dates. Jira follows each site's own format. */
function dateReader(samples: string[]): { read: (text: string) => Date | null; unsure: boolean } {
  const numeric = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/;
  const pairs = samples.flatMap((text) => {
    const match = numeric.exec(text);
    return match ? [[Number(match[1]), Number(match[2])] as const] : [];
  });
  const monthFirst = pairs.some(([, second]) => second > 12);
  const unsure = pairs.length > 0 && !monthFirst && !pairs.some(([first]) => first > 12);
  const read = (text: string): Date | null => {
    const time = /(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([ap]\.?m)?/i.exec(text);
    let hour = Number(time?.[1] ?? 0);
    if (time?.[4]) hour = (hour % 12) + (/^p/i.test(time[4]) ? 12 : 0);
    let year: number, month: number, day: number;
    const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(text);
    const named = /^(\d{1,2})[\s/.-]([a-z]{3})[a-z]*\.?[\s/.-](\d{2,4})/i.exec(text);
    const plain = numeric.exec(text);
    if (iso) [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    else if (named) [year, month, day] = [Number(named[3]), MONTHS.indexOf(named[2]!.toLowerCase()) + 1, Number(named[1])];
    else if (plain) {
      const [first, second] = [Number(plain[1]), Number(plain[2])];
      [year, month, day] = [Number(plain[3]), monthFirst ? first : second, monthFirst ? second : first];
    } else return null;
    if (year < 100) year += 2000;
    // Jira writes times in the time zone of whoever exported them, which is most likely this browser's.
    const date = new Date(year, month - 1, day, hour, Number(time?.[2] ?? 0), Number(time?.[3] ?? 0));
    return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  };
  return { read, unsure };
}
const pad = (value: number): string => String(value).padStart(2, "0");
const calendarDate = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Reads Jira's "Export CSV (all fields)". A file covering several projects gives one bundle for each. */
export async function readJira(content: string, onProgress?: (done: number) => void): Promise<ImportBundle[]> {
  const body = content.replace(/^\uFEFF/, "");
  if (!body.trim()) throw new ImportFileError("That file is empty.");
  const firstLine = body.slice(0, body.search(/[\r\n]|$/));
  // Jira offers these separators when exporting.
  const separator = [",", ";", "\t", "|"].reduce((best, next) => (firstLine.split(next).length > firstLine.split(best).length ? next : best));
  const [header = [], ...lines] = parseCsv(body, separator);
  // Jira repeats a column name once for each value, such as five "Labels" columns.
  const columns = new Map<string, number[]>();
  header.forEach((name, index) => {
    const id = name.trim().toLowerCase();
    columns.set(id, [...(columns.get(id) ?? []), index]);
  });
  if (!columns.has("issue key") || !columns.has("summary") || !columns.has("status")) {
    throw new ImportFileError(
      "That CSV does not look like a Jira export. In Jira, set your language to English and choose Export CSV (all fields).",
    );
  }
  // Spreadsheets add blank rows, and files joined together repeat the header.
  const keyAt = columns.get("issue key")![0]!;
  const filled = lines.filter((row) => row.some((value) => value.trim()) && row[keyAt]?.trim().toLowerCase() !== "issue key");
  const rows = filled.filter((row) => row[keyAt]?.trim());
  const keyless = filled.length - rows.length;
  if (!rows.length) throw new ImportFileError("That export has no tasks in it.");
  if (rows.length > MAX_TASKS) throw tooManyTasks();

  const all = (row: string[], name: string): string[] => (columns.get(name) ?? []).map((index) => row[index]?.trim() ?? "").filter(Boolean);
  const one = (row: string[], name: string): string => all(row, name)[0] ?? "";
  const commentsOf = (row: string[]) => [...all(row, "comment"), ...all(row, "comments")];
  const commentParts = (text: string) => /^([^;\n]{6,40});([^;\n]*);([\s\S]*)$/.exec(text);

  const names = new Map<string, string>();
  for (const [name, indexes] of columns) {
    const ids = columns.get(`${name} id`);
    if (!ids || !["assignee", "reporter", "creator", "watchers"].includes(name)) continue;
    for (const row of rows) indexes.forEach((index, nth) => row[ids[nth]!] && row[index] && names.set(row[ids[nth]!]!, row[index].trim()));
  }
  const dates = dateReader(rows.flatMap((row) => [one(row, "created"), one(row, "due date"), ...commentsOf(row).map((text) => commentParts(text)?.[1] ?? "")]));

  const projects = Map.groupBy(rows, (row) => one(row, "project key") || one(row, "issue key").replace(/-\d+$/, ""));
  const bundles: ImportBundle[] = [];
  let done = 0;
  for (const [key, own] of projects) {
    const dropped = tally();
    const moment = (text: string): string | null => {
      const date = text ? dates.read(text) : null;
      if (text && !date) dropped.add("Dates that could not be read");
      return date?.toISOString() ?? null;
    };
    const person = (id: string, what: string): string => {
      const name = names.get(id) ?? "";
      dropped.add(what, !name);
      return name;
    };
    const convert = (text: string): string => {
      const { text: markdown, images } = wikiToMarkdown(text, (id) => person(id, "Mentions of people the file does not name") || undefined);
      dropped.add("Uploaded images", images);
      return markdown;
    };
    for (const [name, indexes] of columns) {
      const base = name.replace(/ id$/, "");
      if (USED.has(name) || /^(project|σ|custom field \(development\))/.test(name) || (base !== name && columns.has(base))) continue;
      const values = own.reduce((sum, row) => sum + indexes.filter((index) => row[index]?.trim()).length, 0);
      const title = header[indexes[0]!]!.trim();
      if (/^(in|out)ward issue link/.test(name)) {
        // Each relation between two tasks appears once on either side.
        if (name.startsWith("outward")) dropped.add("Relations between tasks", values);
      } else dropped.add(NAMES[name] ?? /^custom field \((.*)\)$/i.exec(title)?.[1] ?? title, values);
    }

    dropped.add("Links to a parent task", own.filter((row) => ["parent", "parent key", "parent id"].some((name) => one(row, name))).length);
    if (!columns.has("log work")) dropped.add("Time spent", own.filter((row) => one(row, "time spent")).length);

    const rank = (row: string[]) => one(row, "custom field (rank)");
    const number = (row: string[]) => Number(/\d+$/.exec(one(row, "issue key"))?.[0] ?? 0);
    const sorted = own.toSorted((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : number(a) - number(b)));
    const types = new Set(own.map((row) => one(row, "issue type")));
    const tasks: SourceTask[] = [];
    const statuses = new Map<string, { place: number; count: number }>();
    for (const row of sorted) {
      const status = one(row, "status") || "No status";
      const place = CATEGORIES.indexOf(one(row, "status category").toLowerCase());
      const seen = statuses.get(status) ?? { place: place < 0 ? 0 : place, count: 0 };
      statuses.set(status, { ...seen, count: seen.count + 1 });
      const type = one(row, "issue type");
      const epic = /^sub-?task$/i.test(type) ? "" : one(row, "parent summary");
      const priority = one(row, "priority").toLowerCase();
      dropped.add("Priorities Plank does not know", Boolean(priority) && !Object.hasOwn(PRIORITIES, priority));
      const due = one(row, "due date");
      const dueDate = due ? dates.read(due) : null;
      if (due && !dueDate) dropped.add("Dates that could not be read");
      const assignee = one(row, "assignee id") || one(row, "assignee");
      tasks.push({
        key: one(row, "issue key"),
        title: one(row, "summary"),
        description: convert(one(row, "description")),
        status,
        priority: Object.hasOwn(PRIORITIES, priority) ? PRIORITIES[priority]! : "none",
        assignees: assignee ? [assignee] : [],
        dueDate: dueDate && calendarDate(dueDate),
        archived: false,
        createdAt: moment(one(row, "created")),
        labels: [...new Set(all(row, "labels"))],
        // Every task having the same type says nothing.
        extras: [...(type && types.size > 1 ? [type] : []), ...(epic ? [epic] : [])],
        comments: commentsOf(row)
          .map((text) => {
            const parts = commentParts(text);
            const written = parts && dates.read(parts[1]!);
            // Old Jira versions export only the text.
            if (!parts || (!written && !names.has(parts[2]!))) {
              dropped.add("Comment authors and dates");
              return { author: "", body: convert(text), createdAt: null };
            }
            dropped.add("Dates that could not be read", !written);
            const author = person(parts[2]!, "Comment authors the file does not name");
            return { author, body: convert(parts[3]!), createdAt: written?.toISOString() ?? null };
          })
          .filter((comment) => comment.body)
          .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "")),
      });
      if (++done % 50 === 0) {
        onProgress?.(done);
        // Lets the page draw while a large file is converted.
        await new Promise((resolve) => setTimeout(resolve));
      }
    }
    const warnings: string[] = [];
    if (dates.unsure) warnings.push("The dates in this file could be day first or month first. Plank reads them as day first, so check a few before importing.");
    if (keyless) warnings.push(`Rows without an issue key are left out: ${keyless.toLocaleString("en")}.`);
    const restricted = own.filter((row) => one(row, "security level")).length;
    if (restricted) {
      warnings.push(`${restricted.toLocaleString("en")} of these tasks have a security level in Jira. In Plank, everyone in this workspace will be able to read them.`);
    }
    if (one(own[0]!, "project type").toLowerCase() === "service_desk") {
      warnings.push("This is a service project. Jira's export does not mark internal notes, so everyone in this workspace will be able to read them.");
    }
    bundles.push(
      fit({
        project: { name: one(own[0]!, "project name") || key, key },
        // The most used finished status goes last, because Plank treats a board's last column as finished work.
        statuses: [...statuses].sort(([, a], [, b]) => a.place - b.place || (a.place === 2 ? a.count - b.count : 0)).map(([name]) => name),
        people: countPeople(tasks, (id) => ({ name: names.get(id) ?? id, email: /^\S+@\S+$/.test(id) ? id : null })),
        tasks,
        extras: "issue types and epics",
        dropped: [...dropped.list(), ...(["creator", "votes", "updated"].some((name) => columns.has(name)) ? ["Creators, votes and dates of last changes"] : [])],
        warnings,
      }),
    );
  }
  return bundles;
}
