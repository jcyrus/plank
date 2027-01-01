import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { pageColumns, pageRows } from "@/lib/db/schema";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { COLUMN_TYPES, HIDDEN_PERSON, MAX_COLUMNS, MAX_OPTIONS, MAX_ROWS, type Option, readCell, type TableData } from "@/lib/page-table";
import { listPeople } from "./boards";
import { UserError } from "./errors";
import { positionFor } from "./ordering";
import { enterCurrentPage, touchPage } from "./pages";

/*
 * Tables in the knowledgebase. Every change takes its turn on the board, like changes to its pages, so a cell can never
 * be written into a column that is being deleted.
 */

/** Together, in bytes. A table is sent whole, so this keeps it quick to open. */
const MAX_SIZE = 2_000_000;
const ROW_GONE = "That row no longer exists.";

const name = z.string().trim().min(1, "Enter a name for the column.").max(60, "Use 60 characters or fewer for the column name.");
const optionName = z.string().trim().min(1, "Enter a name for each choice.").max(60, "Use 60 characters or fewer for a choice.");
const tooMany = `A column can have ${MAX_OPTIONS} choices.`;
const pageId = z.uuid();
const neighbours = { aboveId: z.uuid().nullable(), belowId: z.uuid().nullable() };

export const newColumnInput = z.object({ pageId, name, type: z.enum(COLUMN_TYPES), options: z.array(optionName).max(MAX_OPTIONS, tooMany).default([]) });
export const columnInput = z.object({ pageId, columnId: z.uuid() });
export const saveColumnInput = columnInput.extend({
  name,
  /** Choices as they should be. Those without an ID are new. */
  options: z.array(z.object({ id: z.uuid().optional(), name: optionName })).max(MAX_OPTIONS, tooMany).default([]),
  /** Named outright, so that a choice a colleague added meanwhile is not taken for a deleted one. */
  removed: z.array(z.uuid()).default([]),
});
export const moveColumnInput = columnInput.extend(neighbours);
export const newRowInput = z.object({ pageId, aboveId: z.uuid().nullable().default(null) });
export const rowInput = z.object({ pageId, rowId: z.uuid() });
export const moveRowInput = rowInput.extend(neighbours);
/** The value is checked against its column. */
export const cellInput = rowInput.extend({ columnId: z.uuid(), value: z.union([z.string().max(10_000), z.number(), z.boolean(), z.null()]) });

const columnsOf = ({ workspace }: WorkspaceContext, page: string) => and(eq(pageColumns.workspaceId, workspace.id), eq(pageColumns.pageId, page));
const rowsOf = ({ workspace }: WorkspaceContext, page: string) => and(eq(pageRows.workspaceId, workspace.id), eq(pageRows.pageId, page));
const oneColumn = (ctx: WorkspaceContext, input: z.output<typeof columnInput>) => and(columnsOf(ctx, input.pageId), eq(pageColumns.id, input.columnId));
const oneRow = (ctx: WorkspaceContext, input: z.output<typeof rowInput>) => and(rowsOf(ctx, input.pageId), eq(pageRows.id, input.rowId));

/** A whole table. The database decides whether this person may read it. */
export async function loadTable(ctx: WorkspaceContext, boardId: string, page: string): Promise<TableData> {
  const columns = await ctx.db
    .select({ id: pageColumns.id, name: pageColumns.name, type: pageColumns.type, options: pageColumns.options })
    .from(pageColumns)
    .where(columnsOf(ctx, page))
    .orderBy(asc(pageColumns.position), asc(pageColumns.id));
  const rows = await ctx.db
    .select({ id: pageRows.id, cells: pageRows.cells })
    .from(pageRows)
    .where(rowsOf(ctx, page))
    .orderBy(asc(pageRows.position), asc(pageRows.id));
  const holders = columns.filter(({ type }) => type === "person").map(({ id }) => id);
  const people = holders.length ? await listPeople(ctx, boardId) : [];
  if (ctx.role !== "guest") return { columns, rows, people };
  // Guests know some of the people on a board. They get neither the name nor the ID of the others.
  const known = new Set(people.map(({ id }) => id));
  const listed = new Set(columns.map(({ id }) => id));
  const masked = rows.map(({ id, cells }) => ({
    id,
    cells: Object.fromEntries(
      Object.entries(cells)
        // A column added since the columns were read might hold people too.
        .filter(([column]) => listed.has(column))
        .map(([column, value]) => [column, holders.includes(column) && !known.has(String(value)) ? HIDDEN_PERSON : value]),
    ),
  }));
  return { columns, rows: masked, people };
}

/** Checks that the person may edit this table, then makes them wait their turn on its board. */
async function enterTable(ctx: WorkspaceContext, page: string) {
  const found = await enterCurrentPage(ctx, page);
  if (found.kind !== "table") throw new UserError("That page is not a table.");
  return found;
}

const listColumns = (ctx: WorkspaceContext, page: string) =>
  ctx.db.select({ id: pageColumns.id, position: pageColumns.position }).from(pageColumns).where(columnsOf(ctx, page)).orderBy(asc(pageColumns.position), asc(pageColumns.id));
const listRows = (ctx: WorkspaceContext, page: string) =>
  ctx.db.select({ id: pageRows.id, position: pageRows.position }).from(pageRows).where(rowsOf(ctx, page)).orderBy(asc(pageRows.position), asc(pageRows.id));

async function findColumn(ctx: WorkspaceContext, input: z.output<typeof columnInput>) {
  const [column] = await ctx.db.select().from(pageColumns).where(oneColumn(ctx, input));
  if (!column) throw new UserError("That column no longer exists.");
  return column;
}

function checkOptions(options: Option[]): Option[] {
  if (options.length > MAX_OPTIONS) throw new UserError(tooMany);
  if (new Set(options.map(({ name }) => name.toLowerCase())).size < options.length) throw new UserError("Give each choice its own name.");
  return options;
}

export async function addColumn(ctx: WorkspaceContext, input: z.output<typeof newColumnInput>): Promise<void> {
  await enterTable(ctx, input.pageId);
  const columns = await listColumns(ctx, input.pageId);
  if (columns.length >= MAX_COLUMNS) throw new UserError(`A table can have ${MAX_COLUMNS} columns.`);
  await ctx.db.insert(pageColumns).values({
    workspaceId: ctx.workspace.id,
    pageId: input.pageId,
    name: input.name,
    type: input.type,
    options: input.type === "select" ? checkOptions(input.options.map((option) => ({ id: crypto.randomUUID(), name: option }))) : [],
    position: positionFor(columns, null, { aboveId: null, belowId: null }),
  });
  await touchPage(ctx, input.pageId);
}

/** Renames a column and changes its choices. Cells that hold a removed choice become empty. */
export async function saveColumn(ctx: WorkspaceContext, input: z.output<typeof saveColumnInput>): Promise<void> {
  await enterTable(ctx, input.pageId);
  const column = await findColumn(ctx, input);
  let { options } = column;
  if (column.type === "select") {
    const removed = new Set(input.removed);
    const current = new Map(options.filter(({ id }) => !removed.has(id)).map((option) => [option.id, option]));
    // A choice that someone else deleted meanwhile stays deleted.
    const wanted = input.options.filter(({ id }) => !id || current.has(id)).map(({ id, name }) => ({ id: id ?? crypto.randomUUID(), name }));
    const mentioned = new Set(wanted.map(({ id }) => id));
    options = checkOptions([...wanted, ...[...current.values()].filter(({ id }) => !mentioned.has(id))]);
    if (removed.size)
      await ctx.db
        .update(pageRows)
        .set({ cells: sql`${pageRows.cells} - ${column.id}::text` })
        .where(and(rowsOf(ctx, input.pageId), sql`${pageRows.cells} ->> ${column.id}::text = any(array[${sql.join([...removed].map((id) => sql`${id}::text`), sql`, `)}])`));
  }
  await ctx.db.update(pageColumns).set({ name: input.name, options }).where(oneColumn(ctx, input));
  await touchPage(ctx, input.pageId);
}

export async function moveColumn(ctx: WorkspaceContext, input: z.output<typeof moveColumnInput>): Promise<void> {
  await enterTable(ctx, input.pageId);
  await findColumn(ctx, input);
  const position = positionFor(await listColumns(ctx, input.pageId), input.columnId, input);
  await ctx.db.update(pageColumns).set({ position }).where(oneColumn(ctx, input));
  await touchPage(ctx, input.pageId);
}

/** Deletes a column with everything in it. */
export async function deleteColumn(ctx: WorkspaceContext, input: z.output<typeof columnInput>): Promise<void> {
  await enterTable(ctx, input.pageId);
  await findColumn(ctx, input);
  if ((await listColumns(ctx, input.pageId)).length === 1) throw new UserError("A table needs at least one column.");
  await ctx.db
    .update(pageRows)
    .set({ cells: sql`${pageRows.cells} - ${input.columnId}::text` })
    .where(and(rowsOf(ctx, input.pageId), sql`jsonb_exists(${pageRows.cells}, ${input.columnId}::text)`));
  await ctx.db.delete(pageColumns).where(oneColumn(ctx, input));
  await touchPage(ctx, input.pageId);
}

/** Adds an empty row under another, or at the end. */
export async function addRow(ctx: WorkspaceContext, input: z.output<typeof newRowInput>): Promise<{ id: string }> {
  await enterTable(ctx, input.pageId);
  const rows = await listRows(ctx, input.pageId);
  if (rows.length >= MAX_ROWS) throw new UserError(`A table can have ${MAX_ROWS.toLocaleString("en-GB")} rows.`);
  const [created] = await ctx.db
    .insert(pageRows)
    .values({ workspaceId: ctx.workspace.id, pageId: input.pageId, position: positionFor(rows, null, { aboveId: input.aboveId, belowId: null }) })
    .returning({ id: pageRows.id });
  await touchPage(ctx, input.pageId);
  return created!;
}

export async function moveRow(ctx: WorkspaceContext, input: z.output<typeof moveRowInput>): Promise<void> {
  await enterTable(ctx, input.pageId);
  const position = positionFor(await listRows(ctx, input.pageId), input.rowId, input);
  const moved = await ctx.db.update(pageRows).set({ position }).where(oneRow(ctx, input)).returning({ id: pageRows.id });
  if (!moved.length) throw new UserError(ROW_GONE);
  await touchPage(ctx, input.pageId);
}

export async function deleteRow(ctx: WorkspaceContext, input: z.output<typeof rowInput>): Promise<void> {
  await enterTable(ctx, input.pageId);
  await ctx.db.delete(pageRows).where(oneRow(ctx, input));
  await touchPage(ctx, input.pageId);
}

/** Changes one cell and leaves the rest of its row as it is, whoever else is editing that. */
export async function setCell(ctx: WorkspaceContext, input: z.output<typeof cellInput>): Promise<void> {
  const page = await enterTable(ctx, input.pageId);
  const column = await findColumn(ctx, input);
  const read = readCell(column, input.value);
  if (read.error !== undefined) throw new UserError(read.error);
  const { value } = read;
  if (column.type === "person" && value !== null && !(await listPeople(ctx, page.boardId)).some(({ id }) => id === value))
    throw new UserError("That person can no longer open this board.");
  const changed = await ctx.db
    .update(pageRows)
    .set({ cells: value === null ? sql`${pageRows.cells} - ${column.id}::text` : sql`${pageRows.cells} || jsonb_build_object(${column.id}::text, ${JSON.stringify(value)}::jsonb)` })
    .where(oneRow(ctx, input))
    .returning({ id: pageRows.id });
  if (!changed.length) throw new UserError(ROW_GONE);
  if (typeof value === "string") {
    const [size] = await ctx.db.select({ bytes: sql<number>`sum(octet_length(${pageRows.cells}::text))::int` }).from(pageRows).where(rowsOf(ctx, input.pageId));
    if (size!.bytes > MAX_SIZE) throw new UserError("This table is full. Shorten or delete something first, or start another table.");
  }
  await touchPage(ctx, input.pageId);
}
