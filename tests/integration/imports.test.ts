import type { PoolClient } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { z } from "zod";
import { createTenantDb, type WorkspaceContext } from "@/lib/db/context";
import { createBoard, deleteBoard, findBoard, listBoards, listCards, listColumns, listLabels } from "@/services/boards";
import { importTasks, importTasksInput, listImports, startImport, startImportInput, undoImport } from "@/services/imports";
import { addComment, assign, createTask, deleteComment, editComment, loadTask } from "@/services/tasks";
import { createPool } from "./database";

const owner = createPool("owner");
const app = createPool("app", 10);
const tenant = createTenantDb(app);
const DENIED = { code: "42501" };

type Who = "admin" | "member" | "viewer" | "other";
let ids: Record<Who, string>;
let ws: Record<"alpha" | "bravo", string>;

const run = <T>(who: Who, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  tenant.withWorkspace(ids[who], who === "other" ? "bravo" : "alpha", fn);
async function raw<T>(who: Who, workspace: string, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await app.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('app.user_id', $1, true), set_config('app.workspace_id', $2, true)", [ids[who], workspace]);
    const result = await fn(c);
    await c.query("commit");
    return result;
  } catch (error) {
    await c.query("rollback");
    throw error;
  } finally {
    c.release();
  }
}

type StartInput = z.input<typeof startImportInput>;
type TaskInput = z.input<typeof importTasksInput>["tasks"][number];
const start = (who: Who, input: Partial<StartInput> = {}) =>
  run(who, (ctx) =>
    startImport(
      ctx,
      startImportInput.parse({
        fileName: "plane.json",
        board: { name: "Harbor Shop", key: "SHOP" },
        statuses: [{ name: "Todo", column: { name: "Todo" } }, { name: "Done", column: { name: "Done" } }],
        labels: ["Bug", "bug", "UI"],
        ...input,
      }),
    ),
  );
const task = (key: string, columnId: string, more: Partial<TaskInput> = {}): TaskInput => ({
  key, columnId, title: `Task ${key}`, description: "", priority: "none", assigneeIds: [], dueDate: null,
  archived: false, createdAt: "2025-01-02T03:04:05.000Z", labelIds: [], comments: [], ...more,
});
const send = (who: Who, importId: string, tasks: TaskInput[]) =>
  run(who, (ctx) => importTasks(ctx, importTasksInput.parse({ importId, tasks })));
const boardId = (key: string) => run("admin", async (ctx) => (await findBoard(ctx, key))!.id);

beforeEach(async () => {
  await owner.query("truncate users, workspaces cascade");
  ids = {} as Record<Who, string>;
  ws = {} as typeof ws;
  for (const slug of ["alpha", "bravo"] as const) {
    ws[slug] = (await owner.query<{ id: string }>("insert into workspaces (slug, name) values ($1, $1) returning id", [slug])).rows[0]!.id;
  }
  for (const who of ["admin", "member", "viewer", "other"] as const) {
    ids[who] = (await owner.query<{ id: string }>("insert into users (name, email, email_verified) values ($1, $1 || '@x.test', true) returning id", [who])).rows[0]!.id;
    await owner.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)", [
      who === "other" ? ws.bravo : ws.alpha, ids[who], who === "other" ? "admin" : who,
    ]);
  }
});
afterAll(() => Promise.all([owner.end(), app.end()]));

describe("importing", () => {
  it("creates the board, columns, labels, tasks and comments with their history", async () => {
    const started = await start("admin");
    expect(started.labels.bug).toBe(started.labels.Bug);
    const added = await send("admin", started.id, [
      task("SHOP-7", started.columns.Todo!, {
        title: "First\0", description: "Hello\0", priority: "high", assigneeIds: [ids.member, ids.admin, ids.member], dueDate: "2026-02-03", labelIds: [started.labels.Bug!],
        comments: [{ author: "Pat Partner", body: "Old words", createdAt: "2025-02-03T00:00:00.000Z" }, { author: "", body: "Unsigned", createdAt: null }, { author: "x", body: " ", createdAt: null }],
      }),
      task("SHOP-2\0", started.columns.Todo!, { title: "" }),
      task("SHOP-3", started.columns.Done!, { archived: true }),
    ]);
    expect(added).toBe(3);
    const id = await boardId("SHOP");
    expect((await run("viewer", (ctx) => listColumns(ctx, id))).map(({ name }) => name)).toEqual(["Todo", "Done"]);
    expect((await run("viewer", listLabels)).map(({ name }) => name)).toEqual(["Bug", "UI"]);
    // In file order, with original numbers.
    expect((await run("viewer", (ctx) => listCards(ctx, id))).map(({ number, title }) => [number, title])).toEqual([[7, "First"], [2, "Untitled"]]);
    expect(await run("viewer", (ctx) => listCards(ctx, id, true))).toHaveLength(1);
    expect(await run("viewer", (ctx) => loadTask(ctx, id, 7))).toMatchObject({
      description: "Hello", priority: "high", assigneeIds: expect.toSatisfy((all: string[]) => all.toSorted().join() === [ids.member, ids.admin].toSorted().join()) as string[], dueDate: "2026-02-03", labelIds: [started.labels.Bug],
      comments: [
        { authorId: null, author: "Pat Partner", body: "Old words", createdAt: new Date("2025-02-03") },
        { authorId: null, author: "Former member", body: "Unsigned" },
      ],
    });
    expect((await owner.query("select created_at from tasks where number = 7")).rows).toEqual([{ created_at: new Date("2025-01-02T03:04:05Z") }]);
    // Nobody is told about old work, but later changes notify as usual.
    expect((await owner.query("select 1 from notifications")).rowCount).toBe(0);
    const seven = (await run("admin", (ctx) => loadTask(ctx, id, 7)))!;
    await run("admin", (ctx) => assign(ctx, { taskId: seven.id, userId: ids.viewer, assigned: true }));
    expect((await owner.query("select 1 from notifications")).rowCount).toBe(1);
    // New tasks carry on after the highest number.
    expect(await run("member", (ctx) => createTask(ctx, { columnId: started.columns.Todo!, title: "New" }))).toMatchObject({ key: "SHOP-8" });
  });

  it("can repeat a batch or a whole file without duplicates, even at the same time", async () => {
    const first = await start("admin");
    const batch = [task("SHOP-1", first.columns.Todo!), task("SHOP-2", first.columns.Todo!), task("SHOP-2", first.columns.Todo!)];
    expect((await Promise.all([1, 2, 3].map(() => send("admin", first.id, batch)))).sort()).toEqual([2, 2, 2]);
    const again = await start("admin", {
      board: { id: await boardId("SHOP") },
      statuses: [{ name: "Todo", column: { id: first.columns.Todo! } }, { name: "Done", column: { name: "done" } }],
    });
    // "done" matches the existing column.
    expect(again.columns).toEqual(first.columns);
    expect(again.labels).toEqual(first.labels);
    expect(await send("admin", again.id, [...batch, task("SHOP-3", first.columns.Todo!)])).toBe(1);
    expect(await run("admin", async (ctx) => (await listCards(ctx, await boardId("SHOP"))).length)).toBe(3);
    // A repeat that adds nothing is not worth listing.
    const third = await start("admin", { board: { id: await boardId("SHOP") } });
    expect(await send("admin", third.id, batch)).toBe(0);
    expect((await run("admin", listImports)).map(({ tasks }) => tasks).sort()).toEqual([1, 2]);
  });

  it("numbers tasks normally when the original number is taken or belongs to another key", async () => {
    const started = await start("admin");
    const todo = started.columns.Todo!;
    await run("member", (ctx) => createTask(ctx, { columnId: todo, title: "Mine" }));
    await send("admin", started.id, [task("SHOP-1", todo), task("OPS-40", todo), task("SHOP-3", todo), task("SHOP-9999999", todo)]);
    const cards = await run("admin", async (ctx) => listCards(ctx, await boardId("SHOP")));
    expect(Object.fromEntries(cards.map(({ title, number }) => [title, number]))).toEqual({
      Mine: 1, "Task SHOP-3": 3, "Task SHOP-1": 4, "Task OPS-40": 5, "Task SHOP-9999999": 6,
    });
    // Nor can a direct insert use up the counter.
    const { rows } = await raw("admin", ws.alpha, async (c) =>
      c.query(
        `insert into tasks (workspace_id, board_id, column_id, title, position, created_by, number, import_id, source_id)
         values ($1, $2, $3, 'x', 'zz', $4, 2147483646, $5, 'x') returning number`,
        [ws.alpha, await boardId("SHOP"), todo, ids.admin, started.id],
      ),
    );
    expect(rows).toEqual([{ number: 7 }]);
  });

  it("leaves out people who have since left", async () => {
    const started = await start("admin");
    await owner.query("delete from memberships where user_id = $1", [ids.member]);
    await send("admin", started.id, [task("SHOP-1", started.columns.Todo!, { assigneeIds: [ids.member, ids.viewer] }), task("SHOP-2", started.columns.Todo!, { assigneeIds: [ids.other] })]);
    const cards = await run("admin", async (ctx) => listCards(ctx, await boardId("SHOP")));
    expect(cards.map(({ assigneeIds }) => assigneeIds)).toEqual([[ids.viewer], []]);
  });

  it("saves nothing when starting fails", async () => {
    await run("admin", (ctx) => createBoard(ctx, { name: "Shop", key: "SHOP" }));
    await expect(start("admin")).rejects.toMatchObject({ constraint: "boards_key_unique" });
    await expect(start("admin", { board: { name: "X", key: "NEW" }, statuses: [{ name: "a", column: { id: ids.admin } }] })).rejects.toThrow("no longer exists");
    expect(await run("admin", listBoards)).toHaveLength(1);
    expect(await run("admin", listLabels)).toEqual([]);
  });
});

describe("undoing", () => {
  it("wins cleanly over a batch that was waiting", async () => {
    const started = await start("admin");
    const id = await boardId("SHOP");
    const c = await owner.connect();
    try {
      await c.query("begin");
      await c.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [id]);
      const batch = send("admin", started.id, [task("SHOP-1", started.columns.Todo!)]).catch((error: unknown) => error);
      await expect.poll(async () => (await owner.query("select 1 from pg_locks where locktype = 'advisory' and not granted")).rowCount).toBe(1);
      await c.query("delete from imports");
      await c.query("commit");
      expect(await batch).toMatchObject({ message: expect.stringContaining("undone") as string });
    } finally {
      c.release();
    }
  });
  it("deletes only that import's tasks, with everything attached to them", async () => {
    const started = await start("admin");
    const todo = started.columns.Todo!;
    await send("admin", started.id, [task("SHOP-1", todo, { labelIds: [started.labels.UI!], comments: [{ author: "Pat", body: "Hi", createdAt: null }] })]);
    await run("member", (ctx) => createTask(ctx, { columnId: todo, title: "Mine" }));
    const imported = (await owner.query<{ id: string }>("select id from tasks where import_id is not null")).rows[0]!.id;
    await owner.query("insert into attachments (workspace_id, task_id, uploaded_by, name, size, ready_at) values ($1, $2, $3, 'a', 1, now())", [ws.alpha, imported, ids.member]);
    await owner.query("truncate storage_deletions");
    expect(await run("admin", listImports)).toMatchObject([{ fileName: "plane.json", boardKey: "SHOP", author: "admin", tasks: 1 }]);
    await run("admin", (ctx) => undoImport(ctx, { importId: started.id }));
    const cards = await run("admin", async (ctx) => listCards(ctx, await boardId("SHOP")));
    expect(cards.map(({ title }) => title)).toEqual(["Mine"]);
    expect((await owner.query("select 1 from comments")).rowCount).toBe(0);
    expect((await owner.query("select 1 from storage_deletions")).rowCount).toBe(1);
    await expect(run("admin", (ctx) => undoImport(ctx, { importId: started.id }))).rejects.toThrow("already been undone");
    await expect(send("admin", started.id, [task("SHOP-1", todo)])).rejects.toThrow("undone");
  });
  it("goes away with its board", async () => {
    const started = await start("admin");
    await send("admin", started.id, [task("SHOP-1", started.columns.Todo!)]);
    await run("admin", async (ctx) => deleteBoard(ctx, { boardId: await boardId("SHOP"), confirmation: "SHOP" }));
    expect((await owner.query("select 1 from imports union all select 1 from tasks")).rowCount).toBe(0);
  });
});

describe("isolation and roles", () => {
  it("is for admins only", async () => {
    const started = await start("admin");
    for (const who of ["member", "viewer"] as const) {
      await expect(start(who)).rejects.toThrow();
      await expect(send(who, started.id, [task("SHOP-1", started.columns.Todo!)])).rejects.toThrow();
      await expect(run(who, (ctx) => undoImport(ctx, { importId: started.id }))).rejects.toThrow();
      expect(await run(who, listImports)).toEqual([]);
      expect((await raw(who, ws.alpha, (c) => c.query("delete from imports"))).rowCount).toBe(0);
    }
  });

  it("never crosses workspaces", async () => {
    const mine = await start("admin");
    const theirs = await start("other");
    await expect(send("other", mine.id, [task("SHOP-1", theirs.columns.Todo!)])).rejects.toThrow("undone");
    await expect(run("other", (ctx) => undoImport(ctx, { importId: mine.id }))).rejects.toThrow("already been undone");
    await expect(start("other", { board: { id: await boardId("SHOP") } })).rejects.toThrow("no longer exists");
    await expect(send("other", theirs.id, [task("SHOP-1", mine.columns.Todo!)])).rejects.toMatchObject({ constraint: "tasks_column_fk" });
    // Labels from elsewhere are ignored.
    await send("admin", mine.id, [task("SHOP-1", mine.columns.Todo!)]);
    await send("other", theirs.id, [task("SHOP-2", theirs.columns.Todo!, { labelIds: [mine.labels.Bug!] })]);
    expect((await owner.query("select 1 from task_labels")).rowCount).toBe(0);
    expect((await run("other", listImports)).map(({ id }) => id)).toEqual([theirs.id]);
    for (const context of [ws.alpha, ws.bravo]) {
      expect((await raw("other", context, (c) => c.query("select 1 from imports where workspace_id = $1", [ws.alpha]))).rowCount).toBe(0);
      expect((await raw("other", context, (c) => c.query("delete from imports where workspace_id = $1", [ws.alpha]))).rowCount).toBe(0);
    }
    const insert = "insert into imports (workspace_id, board_id, file_name, created_by) values ($1, $2, 'x', $3)";
    const alphaBoard = await boardId("SHOP");
    await expect(raw("other", ws.bravo, (c) => c.query(insert, [ws.alpha, alphaBoard, ids.other]))).rejects.toMatchObject(DENIED);
    await expect(raw("other", ws.bravo, (c) => c.query(insert, [ws.bravo, alphaBoard, ids.other]))).rejects.toMatchObject({ constraint: "imports_board_fk" });
  });

  it("keeps ordinary rows from claiming to be imported, or old, or someone else's", async () => {
    const started = await start("admin");
    const id = await boardId("SHOP");
    await send("admin", started.id, [task("SHOP-1", started.columns.Todo!)]);
    await run("member", (ctx) => createTask(ctx, { columnId: started.columns.Todo!, title: "Mine" }));
    const tasks = Object.fromEntries((await owner.query<{ number: number; id: string }>("select number, id from tasks")).rows.map((t) => [t.number, t.id]));
    const insertTask = `insert into tasks (workspace_id, board_id, column_id, title, position, created_by, number, created_at, import_id, source_id)
      values ($1, $2, $3, 'x', $4, $5, 50, '2001-01-01', $6, $7) returning number, created_at > now() - interval '1 minute' as fresh`;
    await expect(raw("member", ws.alpha, (c) => c.query(insertTask, [ws.alpha, id, started.columns.Todo, "b1", ids.member, started.id, "SHOP-50"]))).rejects.toMatchObject(DENIED);
    // A number and date given to an ordinary task are ignored.
    const { rows } = await raw("member", ws.alpha, (c) => c.query(insertTask, [ws.alpha, id, started.columns.Todo, "b1", ids.member, null, null]));
    expect(rows).toEqual([{ number: 3, fresh: true }]);
    await expect(raw("admin", ws.alpha, (c) => c.query("update tasks set import_id = null, source_id = null"))).rejects.toMatchObject(DENIED);

    const insertComment = `insert into comments (workspace_id, task_id, author_id, author_name, body, created_at)
      values ($1, $2, $3, 'Someone', 'x', '2001-01-01') returning author_name, created_at > now() - interval '1 minute' as fresh`;
    await expect(raw("member", ws.alpha, (c) => c.query(insertComment, [ws.alpha, tasks[1], null]))).rejects.toMatchObject(DENIED);
    // Not even an admin can add an authorless comment to a task that was not imported.
    await expect(raw("admin", ws.alpha, (c) => c.query(insertComment, [ws.alpha, tasks[2], null]))).rejects.toMatchObject(DENIED);
    expect((await raw("member", ws.alpha, (c) => c.query(insertComment, [ws.alpha, tasks[2], ids.member]))).rows).toEqual([{ author_name: "member", fresh: true }]);
  });

  it("lets nobody edit an imported comment, and only admins delete it", async () => {
    const started = await start("admin");
    await send("admin", started.id, [task("SHOP-1", started.columns.Todo!, { comments: [{ author: "Pat", body: "Hi", createdAt: null }] })]);
    const { rows } = await owner.query<{ id: string; task_id: string }>("select id, task_id from comments");
    const commentId = rows[0]!.id;
    for (const who of ["member", "admin"] as const) {
      await expect(run(who, (ctx) => editComment(ctx, { commentId, body: "x", mentions: [] }))).rejects.toThrow("only your own");
    }
    await expect(run("member", (ctx) => deleteComment(ctx, { commentId }))).rejects.toThrow();
    await run("member", (ctx) => addComment(ctx, { taskId: rows[0]!.task_id, body: "Reply", mentions: [] }));
    await run("admin", (ctx) => deleteComment(ctx, { commentId }));
    expect((await owner.query("select 1 from comments")).rowCount).toBe(1);
  });
});
