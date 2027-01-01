/* What a knowledgebase table can hold, shared by the browser and the server. */

export const COLUMN_TYPES = ["text", "number", "date", "checkbox", "select", "person", "link"] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];
export const TYPE_NAMES: Record<ColumnType, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  checkbox: "Checkbox",
  select: "Choice",
  person: "Person",
  link: "Link",
};

export const MAX_COLUMNS = 30;
export const MAX_ROWS = 1000;
export const MAX_OPTIONS = 50;
export const MAX_CELL = 2000;
export const MIN_DATE = "1900-01-01";
export const MAX_DATE = "2999-12-31";

export interface Option {
  id: string;
  name: string;
}
export interface TableColumn {
  id: string;
  name: string;
  type: ColumnType;
  /** For choices only, in the order they are offered. */
  options: Option[];
}
/** A choice or person is kept by ID. An empty cell has no value at all, and neither has an unticked box. */
export type CellValue = string | number | true;
export interface TableRow {
  id: string;
  cells: Record<string, CellValue>;
}
export interface TablePerson {
  id: string;
  name: string;
}
export interface TableData {
  columns: TableColumn[];
  rows: TableRow[];
  people: TablePerson[];
}

/** Stands in for a person whose name this reader may not see. */
export const HIDDEN_PERSON = "hidden";

const SCHEMES = new Set(["http:", "https:", "mailto:"]);

/** An address that is safe to open, or null. Adds what people leave out: "plank.dev" and "me@plank.dev" both work. */
export function readLink(text: string): string | null {
  const typed = text.trim();
  if (!typed || /\s/.test(typed)) return null;
  const full = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(typed) ? typed : /^[^/@]+@[^/@]+$/.test(typed) ? `mailto:${typed}` : `https://${typed}`;
  let url: URL;
  try {
    url = new URL(full);
  } catch {
    return null;
  }
  if (!SCHEMES.has(url.protocol)) return null;
  // A browser would hide a name before the @, which can make one site look like another.
  if (url.protocol !== "mailto:" && (url.username || url.password || !/[.:]|^localhost$/.test(url.hostname))) return null;
  return url.href;
}

function isDate(text: string): boolean {
  if (!/^\d{4}-\d\d-\d\d$/.test(text) || text < MIN_DATE || text > MAX_DATE) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

export type ReadCell = { value: CellValue | null; error?: undefined } | { error: string };

/** Turns what someone entered into what the cell keeps, null if it is to be empty. Whether a person exists is for the server. */
export function readCell({ type, options }: Pick<TableColumn, "type" | "options">, input: unknown): ReadCell {
  if (input === null || input === false || (typeof input === "string" && !input.trim())) return { value: null };
  if (type === "checkbox") return input === true ? { value: true } : { error: "A checkbox is either ticked or not." };
  if (type === "number") {
    const text = typeof input === "number" ? String(input) : typeof input === "string" ? input.trim() : "";
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) return { error: "Enter a number, such as 1234.5." };
    const value = Number(text);
    // Past this, digits would change without a word.
    if (Math.abs(value) > Number.MAX_SAFE_INTEGER) return { error: "That number is too long to keep exactly. Use a text column for it." };
    return { value: value || 0 };
  }
  if (typeof input !== "string") return { error: "That value does not fit this column." };
  const text = input.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  if (!text) return { value: null };
  if (text.length > MAX_CELL) return { error: `Use ${MAX_CELL.toLocaleString("en-GB")} characters or fewer in a cell.` };
  switch (type) {
    case "text":
      return { value: text };
    case "date":
      return isDate(text) ? { value: text } : { error: "Enter a date between 1900 and 2999." };
    case "link": {
      const link = readLink(text);
      if (!link) return { error: "Enter a web or email address, such as https://example.com." };
      return link.length > MAX_CELL ? { error: "That address is too long." } : { value: link };
    }
    case "select":
      return options.some(({ id }) => id === text) ? { value: text } : { error: "That choice no longer exists." };
    case "person":
      return { value: text };
  }
}

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** A cell as people read it. */
export function cellText({ type, options }: Pick<TableColumn, "type" | "options">, value: CellValue | undefined, people: TablePerson[]): string {
  if (value === undefined) return "";
  switch (type) {
    case "checkbox":
      return "Yes";
    case "date":
      return day.format(new Date(`${String(value)}T00:00:00Z`));
    case "select":
      return options.find(({ id }) => id === value)?.name ?? "";
    case "person":
      return people.find(({ id }) => id === value)?.name ?? (value === HIDDEN_PERSON ? "Someone" : "Someone who left");
    case "link":
      return String(value).replace(/^(https:\/\/|mailto:)/, "").replace(/^([^/]+)\/$/, "$1");
    default:
      return String(value);
  }
}

export interface TableSort {
  columnId: string;
  descending: boolean;
}
const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Sorts rows by one column. Empty cells come last either way, and equal ones keep their order. */
export function sortRows(rows: TableRow[], sort: TableSort | null, columns: TableColumn[], people: TablePerson[]): TableRow[] {
  const column = columns.find(({ id }) => id === sort?.columnId);
  if (!sort || !column) return rows;
  const place = new Map(column.options.map(({ id }, index) => [id, index]));
  const key = (row: TableRow): string | number | null => {
    const value = row.cells[column.id];
    if (value === undefined) return null;
    if (column.type === "select") return place.get(String(value)) ?? null;
    if (column.type === "person") return cellText(column, value, people);
    return value === true ? 1 : value;
  };
  return rows
    .map((row) => ({ row, key: key(row) }))
    .sort((a, b) => {
      if (a.key === null || b.key === null) return Number(a.key === null) - Number(b.key === null);
      const order = typeof a.key === "number" && typeof b.key === "number" ? a.key - b.key : byName.compare(String(a.key), String(b.key));
      return sort.descending ? -order : order;
    })
    .map(({ row }) => row);
}

/** Rows that hold every word, in any of their cells. */
export function filterRows(rows: TableRow[], text: string, columns: TableColumn[], people: TablePerson[]): TableRow[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((row) => {
    const shown = columns
      // "Yes" is how a tick is read out. Nobody sees it, so it should not match.
      .map((column) => (column.type === "checkbox" ? "" : cellText(column, row.cells[column.id], people)))
      .join("\n")
      .toLowerCase();
    return words.every((word) => shown.includes(word));
  });
}
