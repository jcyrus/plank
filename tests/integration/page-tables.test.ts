import type { PoolClient } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTenantDb, type WorkspaceContext } from "@/lib/db/context";
import type { ColumnType } from "@/lib/page-table";
import { setVisibility } from "@/services/access";
import { createBoard, findBoard } from "@/services/boards";
import { addColumn, addRow, deleteColumn, deleteRow, loadTable, moveColumn, moveRow, saveColumn, setCell } from "@/services/page-tables";
import { archivePage, createPage, deletePage, loadPage, savePage, sharePage } from "@/services/pages";
import { createPool } from "./database";

const owner = createPool("owner");
const app = createPool("app", 10);
const tenant = createTenantDb(app);

type Who = "admin" | "member" | "viewer" | "guest" | "other";
let ids: Record<Who, string>;
let wsA: string;
let board: string;
let pageId: string;

const run = <T>(who: Who, fn: (ctx: WorkspaceContext) => Promise<T>) => tenant.withWorkspace(ids[who], who === "other" ? "bravo" : "alpha", fn);
const load = (who: Who = "member") => run(who, (ctx) => loadTable(ctx, board, pageId));
const names = async () => (await load()).columns.map(({ name }) => name);
const column = async (name: string) => (await load()).columns.find((one) => one.name === name)!;
async function addOne(name: string, type: ColumnType, options: string[] = []) {
  await run("member", (ctx) => addColumn(ctx, { pageId, name, type, options }));
  return column(name);
}
const row = async (aboveId: string | null = null) => (await run("member", (ctx) => addRow(ctx, { pageId, aboveId }))).id;
const set = (rowId: string, columnId: string, value: string | number | boolean | null, who: Who = "member") =>
  run(who, (ctx) => setCell(ctx, { pageId, rowId, columnId, value }));
const share = () => run("member", (ctx) => sharePage(ctx, { pageId, shared: true }));

/** As if application code forgot every check. */
async function raw(who: Who, text: string, values: unknown[] = []) {
  const c: PoolClient = await app.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('app.user_id', $1, true), set_config('app.workspace_id', $2, true)", [ids[who], wsA]);
    const result = await c.query(text, values);
    await c.query("commit");
    return result;
  } catch (error) {
    await c.query("rollback");
    throw error;
  } finally {
    c.release();
  }
}

beforeEach(async () => {
  await owner.query("truncate workspaces, users cascade");
  const make = async (sql: string, ...params: string[]) => (await owner.query<{ id: string }>(sql, params)).rows[0]!.id;
  wsA = await make("insert into workspaces (slug, name) values ('alpha', 'A') returning id");
  const wsB = await make("insert into workspaces (slug, name) values ('bravo', 'B') returning id");
  ids = {} as Record<Who, string>;
  for (const who of ["admin", "member", "viewer", "guest", "other"] as const) {
    ids[who] = await make("insert into users (name, email, email_verified) values ($1, $1 || '@x.test', true) returning id", who);
    if (who === "guest") continue;
    await owner.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)", [who === "other" ? wsB : wsA, ids[who], who === "other" ? "admin" : who]);
  }
  await run("admin", (ctx) => createBoard(ctx, { name: "Website", key: "WEB" }));
  board = (await run("admin", (ctx) => findBoard(ctx, "WEB")))!.id;
  await owner.query("insert into board_guests (workspace_id, board_id, user_id) values ($1, $2, $3)", [wsA, board, ids.guest]);
  pageId = (await run("member", (ctx) => createPage(ctx, { boardId: board, parentId: null, title: "Accounts", body: "", kind: "table" }))).id;
});
afterAll(async () => {
  await Promise.all([owner.end(), app.end()]);
});

describe("access", () => {
  const writes = () => [
    ["insert into page_columns (workspace_id, page_id, name, type, position) values ($1, $2, 'x', 'text', 'b1')", [wsA, pageId]],
    ["insert into page_rows (workspace_id, page_id, position) values ($1, $2, 'b1')", [wsA, pageId]],
  ] as const;
  const changes = ["update page_columns set name = 'x'", "update page_rows set cells = '{}'", "delete from page_rows", "delete from page_columns"];

  it("keeps tables inside their workspace", async () => {
    await row();
    expect(await load("other")).toEqual({ columns: [], rows: [], people: [] });
    await expect(run("other", (ctx) => addRow(ctx, { pageId, aboveId: null }))).rejects.toThrow("no longer exists");
    for (const [text, values] of writes()) await expect(raw("other", text, [...values])).rejects.toMatchObject({ code: "42501" });
    for (const text of changes) expect((await raw("other", text)).rowCount, text).toBe(0);
  });

  it("follows a restricted board", async () => {
    await row();
    await run("admin", (ctx) => setVisibility(ctx, { boardId: board, visibility: "restricted" }));
    expect((await load("member")).columns).toEqual([]);
    expect((await load("admin")).rows).toHaveLength(1);
    await expect(run("member", (ctx) => addRow(ctx, { pageId, aboveId: null }))).rejects.toThrow("no longer exists");
  });

  it("lets viewers read but not change, even past the service", async () => {
    const id = await row();
    const { id: first } = await column("Name");
    await set(id, first, "Acme");
    expect((await load("viewer")).rows).toEqual([{ id, cells: { [first]: "Acme" } }]);
    await expect(set(id, first, "x", "viewer")).rejects.toThrow("not change it");
    for (const [text, values] of writes()) await expect(raw("viewer", text, [...values])).rejects.toMatchObject({ code: "42501" });
    for (const text of changes) expect((await raw("viewer", text)).rowCount, text).toBe(0);
  });

  it("gives guests shared tables only, to read", async () => {
    const id = await row();
    const { id: first } = await column("Name");
    await set(id, first, "Acme");
    expect(await load("guest")).toEqual({ columns: [], rows: [], people: [] });
    expect((await raw("guest", "select from page_rows")).rowCount).toBe(0);
    await share();
    expect((await load("guest")).rows).toEqual([{ id, cells: { [first]: "Acme" } }]);
    await expect(set(id, first, "x", "guest")).rejects.toThrow("not change it");
    for (const [text, values] of writes()) await expect(raw("guest", text, [...values])).rejects.toMatchObject({ code: "42501" });
    for (const text of changes) expect((await raw("guest", text)).rowCount, text).toBe(0);
    await run("member", (ctx) => archivePage(ctx, { pageId }));
    expect((await load("guest")).columns).toEqual([]);
    expect((await raw("guest", "select from page_columns")).rowCount).toBe(0);
  });

  it("does not show a guest people they do not know", async () => {
    const owners = await addOne("Owner", "person");
    const [a, b] = [await row(), await row()];
    await set(a, owners.id, ids.admin);
    await set(b, owners.id, ids.guest);
    await share();
    const seen = await load("guest");
    expect(seen.rows.map(({ cells }) => cells[owners.id])).toEqual(["hidden", ids.guest]);
    expect(JSON.stringify(seen)).not.toContain(ids.admin);
    expect(JSON.stringify(seen)).not.toContain("@");
  });

  it("does not send a guest values of a column they were not told about", async () => {
    const id = await row();
    await share();
    await owner.query("update page_rows set cells = jsonb_build_object(gen_random_uuid()::text, $1::text)", [ids.admin]);
    expect((await load("guest")).rows).toEqual([{ id, cells: {} }]);
  });

  it("does not let a column change page or type, nor a row its page", async () => {
    await row();
    for (const text of ["update page_columns set type = 'number'", "update page_columns set page_id = gen_random_uuid()", "update page_rows set page_id = gen_random_uuid()"])
      await expect(raw("admin", text)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("cells", () => {
  it("keep values of the right type only", async () => {
    const id = await row();
    const size = await addOne("Size", "select", ["Small", "Large"]);
    const good: [ColumnType, string | number | boolean, unknown][] = [
      ["text", "It's \"quoted\" \\ and {json}", "It's \"quoted\" \\ and {json}"],
      ["number", "12.5", 12.5],
      ["date", "2027-01-31", "2027-01-31"],
      ["checkbox", true, true],
      ["person", ids.viewer, ids.viewer],
      ["link", "example.com", "https://example.com/"],
    ];
    for (const [type, value, kept] of good) {
      const { id: at } = await addOne(type, type);
      await set(id, at, value);
      expect((await load()).rows[0]!.cells[at], type).toEqual(kept);
      await set(id, at, null);
      expect((await load()).rows[0]!.cells, type).toEqual({});
    }
    await set(id, size.id, size.options[1]!.id);
    await expect(set(id, size.id, "Large")).rejects.toThrow("choice no longer exists");
    await expect(set(id, (await column("number")).id, "lots")).rejects.toThrow("Enter a number");
    await expect(set(id, (await column("link")).id, "javascript:alert(1)")).rejects.toThrow("web or email address");
    // Not on this board, and not anyone at all.
    await expect(set(id, (await column("person")).id, ids.other)).rejects.toThrow("can no longer open this board");
    await expect(set(id, (await column("person")).id, "x")).rejects.toThrow("can no longer open this board");
    expect((await load()).rows[0]!.cells).toEqual({ [size.id]: size.options[1]!.id });
  });

  it("keep everyone's work when a row is edited at once", async () => {
    const id = await row();
    const columns = [await column("Name"), ...(await Promise.all(["b", "c", "d", "e"].map((name) => addOne(name, "text"))))];
    await Promise.all(columns.map(({ id: at, name }, index) => set(id, at, name, index % 2 ? "admin" : "member")));
    expect((await load()).rows[0]!.cells).toEqual(Object.fromEntries(columns.map(({ id: at, name }) => [at, name])));
  });

  it("leave nothing behind in a column that is deleted meanwhile", async () => {
    const id = await row();
    const extra = await addOne("Extra", "text");
    await Promise.allSettled([set(id, extra.id, "late"), run("admin", (ctx) => deleteColumn(ctx, { pageId, columnId: extra.id })), set(id, extra.id, "later")]);
    expect((await load()).rows[0]!.cells).toEqual({});
  });

  it("belong to a row and column of this table", async () => {
    const id = await row();
    const { id: first } = await column("Name");
    const other = (await run("member", (ctx) => createPage(ctx, { boardId: board, parentId: null, title: "Other", body: "", kind: "table" }))).id;
    await expect(run("member", (ctx) => setCell(ctx, { pageId: other, rowId: id, columnId: first, value: "x" }))).rejects.toThrow("column no longer exists");
    await run("member", (ctx) => deleteRow(ctx, { pageId, rowId: id }));
    await expect(set(id, first, "x")).rejects.toThrow("row no longer exists");
  });

  it("stop before the table is too large to open", async () => {
    const id = await row();
    const { id: first } = await column("Name");
    await owner.query("insert into page_rows (workspace_id, page_id, position, cells) select $1, $2, 'b' || n, jsonb_build_object($3::text, repeat('x', 2000)) from generate_series(1, 900) n", [wsA, pageId, first]);
    await expect(set(id, first, "y".repeat(2000))).resolves.toBeUndefined();
    await owner.query("update page_rows set cells = jsonb_build_object($1::text, repeat('x', 2300))", [first]);
    await expect(set(id, first, "y".repeat(2000))).rejects.toThrow("This table is full");
    // Room can still be made.
    await expect(set(id, first, null)).resolves.toBeUndefined();
  });
});

describe("columns and rows", () => {
  it("start with one column and keep their order", async () => {
    expect(await names()).toEqual(["Name"]);
    const [b, c] = [await addOne("B", "text"), await addOne("C", "text")];
    await run("member", (ctx) => moveColumn(ctx, { pageId, columnId: c.id, aboveId: null, belowId: b.id }));
    expect(await names()).toEqual(["Name", "C", "B"]);
    const [one, two] = [await row(), await row()];
    const between = await row(one);
    expect((await load()).rows.map(({ id }) => id)).toEqual([one, between, two]);
    await run("member", (ctx) => moveRow(ctx, { pageId, rowId: two, aboveId: null, belowId: one }));
    expect((await load()).rows.map(({ id }) => id)).toEqual([two, one, between]);
  });

  it("give simultaneous new rows places of their own", async () => {
    await Promise.all(Array.from({ length: 8 }, () => row()));
    const { rows } = await owner.query("select count(distinct position)::int as places from page_rows");
    expect(rows[0].places).toBe(8);
  });

  it("change a select column's choices without losing a colleague's", async () => {
    const id = await row();
    const size = await addOne("Size", "select", ["Small", "Large"]);
    const [small, large] = size.options as [{ id: string; name: string }, { id: string; name: string }];
    await set(id, size.id, small.id);
    await run("admin", (ctx) => saveColumn(ctx, { pageId, columnId: size.id, name: "Size", options: [small, large, { name: "Huge" }], removed: [] }));
    // This person had not seen Huge.
    await run("member", (ctx) => saveColumn(ctx, { pageId, columnId: size.id, name: "Fit", options: [{ ...large, name: "Big" }], removed: [small.id] }));
    const now = await column("Fit");
    expect(now.options.map(({ name }) => name)).toEqual(["Big", "Huge"]);
    expect(now.options[0]!.id).toBe(large.id);
    expect((await load()).rows[0]!.cells).toEqual({});
    await expect(run("member", (ctx) => saveColumn(ctx, { pageId, columnId: size.id, name: "Fit", options: [{ name: "a" }, { name: "A" }], removed: [] }))).rejects.toThrow("its own name");
  });

  it("have limits", async () => {
    const { id: only } = await column("Name");
    await expect(run("member", (ctx) => deleteColumn(ctx, { pageId, columnId: only }))).rejects.toThrow("at least one column");
    await owner.query("insert into page_columns (workspace_id, page_id, name, type, position) select $1, $2, 'c', 'text', 'b' || n from generate_series(1, 29) n", [wsA, pageId]);
    await expect(addOne("x", "text")).rejects.toThrow("30 columns");
    await owner.query("insert into page_rows (workspace_id, page_id, position) select $1, $2, 'b' || n from generate_series(1, 1000) n", [wsA, pageId]);
    await expect(row()).rejects.toThrow("1,000 rows");
  });

  it("belong to tables, not documents or archived pages", async () => {
    const doc = (await run("member", (ctx) => createPage(ctx, { boardId: board, parentId: null, title: "Doc", body: "" }))).id;
    await expect(run("member", (ctx) => addRow(ctx, { pageId: doc, aboveId: null }))).rejects.toThrow("not a table");
    // Nor the other way round: text in a table would be found by search, yet shown nowhere.
    await expect(run("member", (ctx) => savePage(ctx, { pageId, title: "Accounts", body: "hidden", version: 1 }))).rejects.toThrow("no text besides");
    await expect(run("member", (ctx) => createPage(ctx, { boardId: board, parentId: null, title: "x", body: "hidden", kind: "table" }))).rejects.toThrow("no text besides");
    const before = (await run("member", (ctx) => loadPage(ctx, board, pageId)))!;
    await run("admin", (ctx) => addRow(ctx, { pageId, aboveId: null }));
    const after = (await run("member", (ctx) => loadPage(ctx, board, pageId)))!;
    expect(after).toMatchObject({ kind: "table", updatedBy: "admin", version: before.version });
    await run("admin", (ctx) => archivePage(ctx, { pageId }));
    await expect(row()).rejects.toThrow("archived");
    await run("admin", (ctx) => deletePage(ctx, { pageId }));
    expect((await owner.query("select from page_rows union all select from page_columns")).rowCount).toBe(0);
  });
});
