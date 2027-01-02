import { listMyTasks } from "@/services/home";
import { resendInvitation, manageGuest, listWorkspaceGuests, inviteMember, acceptInvitation, removeGuest, listMembers, listInvitations, revokeInvitation } from "@/services/members";
import { listNotifications } from "@/services/notifications";
import { startUpload, finishUpload, listAttachments } from "@/services/attachments";
import { setBoardMember, setVisibility, boardRole } from "@/services/access";
import { appendBoardMemory, loadBoardMemory, saveBoardMemory } from "@/services/board-memory";
import { searchTasks } from "@/services/search";
import type { PoolClient } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTenantDb, type WorkspaceContext } from "@/lib/db/context";
import {
  boardError,
  createBoard,
  createColumn,
  createLabel,
  deleteBoard,
  deleteColumn,
  deleteLabel,
  findBoard,
  listBoards,
  listCards,
  listColumns,
  listLabels,
  listPeople,
  moveBoard,
  moveColumn,
  renameColumn,
  type TaskCard,
} from "@/services/boards";
import { UserError } from "@/services/errors";
import {
  addComment,
  archiveTask,
  assign,
  createTask,
  deleteComment,
  detailedTaskInput,
  deleteTask,
  editComment,
  editDescription,
  editTask,
  loadTask,
  moveTask,
  restoreTask,
  setLabel,
  taskError,
} from "@/services/tasks";
import { applyEdits, type BulkChange, reverseEdits } from "@/lib/task-change";
import { deleteFilter, listSavedFilters, saveFilter, savedFilterError, saveFilterInput } from "@/services/saved-filters";
import { editTasks, editTasksInput } from "@/services/task-edits";
import { createPool } from "./database";

const owner = createPool("owner");
const app = createPool("app", 10);
const tenant = createTenantDb(app);
const DENIED = { code: "42501" };

type Who = "admin" | "member" | "viewer" | "other";
let ids: Record<Who, string>;
let wsA: string;
let wsB: string;
let board: string;
let cols: string[];

const run = <T>(who: Who, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  tenant.withWorkspace(ids[who], who === "other" ? "bravo" : "alpha", fn);
const cards = (who: Who = "admin") => run(who, (ctx) => listCards(ctx, board));
const titles = async (column: string) => (await cards()).filter((c) => c.columnId === column).map((c) => c.title);
async function add(...names: string[]): Promise<TaskCard[]> {
  for (const title of names) await run("member", (ctx) => createTask(ctx, { columnId: cols[0]!, title }));
  const all = await cards();
  return names.map((name) => all.find((c) => c.title === name)!);
}
const move = (taskId: string, columnId: string, aboveId: string | null, belowId: string | null) =>
  run("member", (ctx) => moveTask(ctx, { taskId, columnId, aboveId, belowId }));

/** Raw plank_app transaction, as if application code forgot every check. */
async function raw<T>(who: Who, ws: string, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await app.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('app.user_id', $1, true), set_config('app.workspace_id', $2, true)", [ids[who], ws]);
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

beforeEach(async () => {
  await owner.query("truncate workspaces, users cascade");
  const make = async (sql: string, ...params: string[]) => (await owner.query<{ id: string }>(sql, params)).rows[0]!.id;
  [wsA, wsB] = [
    await make("insert into workspaces (slug, name) values ('alpha', 'A') returning id"),
    await make("insert into workspaces (slug, name) values ('bravo', 'B') returning id"),
  ];
  ids = {} as Record<Who, string>;
  for (const who of ["admin", "member", "viewer", "other"] as const) {
    ids[who] = await make("insert into users (name, email, email_verified) values ($1, $1 || '@x.test', true) returning id", who);
    await owner.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)", [
      who === "other" ? wsB : wsA,
      ids[who],
      who === "other" ? "admin" : who,
    ]);
  }
  await run("admin", (ctx) => createBoard(ctx, { name: "Website", key: "WEB" }));
  await run("other", (ctx) => createBoard(ctx, { name: "Secret", key: "SEC" }));
  board = (await run("admin", (ctx) => findBoard(ctx, "WEB")))!.id;
  cols = (await run("admin", (ctx) => listColumns(ctx, board))).map((c) => c.id);
});
afterAll(() => Promise.all([owner.end(), app.end()]));

describe("creating a task with details", () => {
  const label = async (who: Who, name: string) => {
    await run(who, (ctx) => createLabel(ctx, { name, color: "kelp" }));
    return (await run(who, (ctx) => listLabels(ctx))).find((l) => l.name === name)!.id;
  };
  const rows = async (table: string) => (await owner.query(`select 1 from ${table}`)).rowCount;
  const nothingAdded = async () => {
    for (const table of ["tasks", "task_labels", "task_assignees", "notifications"]) expect(await rows(table), table).toBe(0);
  };

  it("saves everything at once and tells the people assigned", async () => {
    const bug = await label("admin", "Bug");
    const created = await run("member", (ctx) =>
      createTask(ctx, {
        columnId: cols[1]!,
        title: "Checkout is cut off",
        description: "On **small** phones",
        priority: "high",
        dueDate: "2027-01-08",
        labelIds: [bug, bug],
        assigneeIds: [ids.admin, ids.member, ids.admin],
      }),
    );
    expect(created).toEqual({ key: "WEB-1", boardKey: "WEB", number: 1 });
    const task = await run("member", (ctx) => loadTask(ctx, board, 1));
    expect(task).toMatchObject({
      columnId: cols[1],
      title: "Checkout is cut off",
      description: "On **small** phones",
      priority: "high",
      dueDate: "2027-01-08",
      labelIds: [bug],
    });
    expect(task!.assigneeIds.toSorted()).toEqual([ids.admin, ids.member].toSorted());
    // Not the person who made it, though they are assigned too.
    const told = await owner.query("select recipient_id, actor_id, kind from notifications");
    expect(told.rows).toEqual([{ recipient_id: ids.admin, actor_id: ids.member, kind: "assigned" }]);
  });

  it("adds nothing if a label or person cannot be used", async () => {
    const bug = await label("admin", "Bug");
    const foreign = await label("other", "Theirs");
    const make = (details: object) => run("member", (ctx) => createTask(ctx, { columnId: cols[0]!, title: "x", ...details }));
    await expect(make({ labelIds: [bug, foreign], assigneeIds: [ids.admin] })).rejects.toThrow("A label you chose no longer exists.");
    await nothingAdded();
    await expect(make({ labelIds: [bug], assigneeIds: [ids.admin, ids.other] })).rejects.toThrow("cannot access this board");
    await nothingAdded();
    // A member of the workspace, but not of this board.
    await run("admin", (ctx) => setVisibility(ctx, { boardId: board, visibility: "restricted" }));
    await run("admin", (ctx) => setBoardMember(ctx, { boardId: board, userId: ids.member, role: "member" }));
    await expect(make({ assigneeIds: [ids.viewer] })).rejects.toThrow("cannot access this board");
    await nothingAdded();
  });

  it("is refused to viewers, and to people outside a restricted board", async () => {
    const make = (who: Who) => run(who, (ctx) => createTask(ctx, { columnId: cols[0]!, title: "x", priority: "low" }));
    await expect(make("viewer")).rejects.toThrow(UserError);
    await expect(make("other")).rejects.toThrow(UserError);
    await run("admin", (ctx) => setVisibility(ctx, { boardId: board, visibility: "restricted" }));
    await expect(make("member")).rejects.toThrow(UserError);
    await nothingAdded();
  });

  it("adds nothing even if the caller handles the refusal and carries on", async () => {
    const refused = await run("member", (ctx) =>
      createTask(ctx, { columnId: cols[0]!, title: "x", labelIds: [ids.member], assigneeIds: [ids.admin] }).catch((e: unknown) => e),
    );
    expect(refused).toBeInstanceOf(UserError);
    await nothingAdded();
  });

  it("does not deadlock with bulk label changes, or with deleting the label", async () => {
    const bug = await label("admin", "Bug");
    const [task] = await add("Existing");
    const make = () => run("member", (ctx) => createTask(ctx, { columnId: cols[0]!, title: "x", labelIds: [bug] }));
    const relabel = (on: boolean) =>
      run("member", (ctx) => editTasks(ctx, { boardId: board, edits: [{ taskIds: [task!.id], change: { labelId: bug, on } }] }));
    await Promise.all([make(), relabel(true), make(), relabel(false), make(), relabel(true), make(), relabel(false)]);
    expect(await rows("tasks")).toBe(5);

    const results = await Promise.allSettled([make(), run("admin", (ctx) => deleteLabel(ctx, { labelId: bug })), make()]);
    for (const result of results) if (result.status === "rejected") expect(result.reason).toBeInstanceOf(UserError);
    expect(results[1]!.status).toBe("fulfilled");
    expect(await rows("task_labels")).toBe(0);
  });

  it("checks each detail", () => {
    const valid = { columnId: cols[0]!, title: "x" };
    expect(detailedTaskInput.safeParse(valid).success).toBe(true);
    for (const bad of [{ title: " " }, { priority: "soon" }, { dueDate: "8 January" }, { description: "x".repeat(100_001) }, { labelIds: ["Bug"] }]) {
      expect(detailedTaskInput.safeParse({ ...valid, ...bad }).success, JSON.stringify(bad).slice(0, 40)).toBe(false);
    }
  });
});

const TABLES = ["boards", "columns", "tasks", "labels", "task_labels", "task_assignees", "comments"];

/** One row in every table of workspace A. */
async function populate(): Promise<{ task: string; label: string; comment: string }> {
  const [task] = await add("Task");
  await run("admin", (ctx) => createLabel(ctx, { name: "Bug", color: "signal" }));
  const label = (await run("admin", listLabels))[0]!.id;
  await run("member", (ctx) => setLabel(ctx, { taskId: task!.id, labelId: label, on: true }));
  await run("member", (ctx) => assign(ctx, { taskId: task!.id, userId: ids.viewer, assigned: true }));
  await run("member", (ctx) => addComment(ctx, { taskId: task!.id, body: "Hello", mentions: [] }));
  return { task: task!.id, label, comment: (await owner.query("select id from comments")).rows[0].id };
}

describe("cross-workspace isolation", () => {
  it.each(TABLES)("hides and protects %s from another workspace's admin", async (table) => {
    await populate();
    const update = { boards: "name = 'x'", columns: "name = 'x'", tasks: "title = 'x'", labels: "name = 'x'", comments: "body = 'x'" }[table];
    for (const context of [wsA, wsB]) {
      await raw("other", context, async (c) => {
        expect((await c.query(`select 1 from ${table} where workspace_id = $1`, [wsA])).rowCount).toBe(0);
        if (update) expect((await c.query(`update ${table} set ${update} where workspace_id = $1`, [wsA])).rowCount).toBe(0);
        expect((await c.query(`delete from ${table} where workspace_id = $1`, [wsA])).rowCount).toBe(0);
      });
    }
    expect((await owner.query(`select 1 from ${table} where workspace_id = $1`, [wsA])).rowCount).toBeGreaterThan(0);
  });

  it("refuses inserts into another workspace, in every table", async () => {
    const { task, label } = await populate();
    const inserts: [string, unknown[]][] = [
      ["insert into boards (workspace_id, key, name, position) values ($1, 'BAD', 'x', 'b1')", [wsA]],
      ["insert into columns (workspace_id, board_id, name, position) values ($1, $2, 'x', 'b1')", [wsA, board]],
      ["insert into tasks (workspace_id, board_id, column_id, title, position, created_by) values ($1, $2, $3, 'x', 'b1', $4)", [wsA, board, cols[1], ids.other]],
      ["insert into labels (workspace_id, name, color) values ($1, 'x', 'plum')", [wsA]],
      ["insert into task_labels (workspace_id, task_id, label_id) values ($1, $2, $3)", [wsA, task, label]],
      ["insert into task_assignees (workspace_id, task_id, user_id) values ($1, $2, $3)", [wsA, task, ids.member]],
      ["insert into comments (workspace_id, task_id, author_id, body) values ($1, $2, $3, 'x')", [wsA, task, ids.other]],
    ];
    for (const [text, params] of inserts) {
      for (const context of [wsA, wsB]) {
        await expect(raw("other", context, (c) => c.query(text, params)), text).rejects.toMatchObject(DENIED);
      }
    }
    // The refused task did not use up a number on A's board.
    expect((await owner.query("select next_task_number from boards where id = $1", [board])).rows[0].next_task_number).toBe(2);
  });

  it("refuses references to another workspace's rows from inside one's own", async () => {
    const { task, label } = await populate();
    const own = await run("other", async (ctx) => {
      const b = (await findBoard(ctx, "SEC"))!.id;
      const column = (await listColumns(ctx, b))[0]!.id;
      await createTask(ctx, { columnId: column, title: "Own" });
      return { board: b, column, task: (await listCards(ctx, b))[0]!.id };
    });
    const attempts: [string, unknown[], string][] = [
      ["update tasks set column_id = $1 where id = $2", [cols[0], own.task], "tasks_column_fk"],
      ["insert into task_assignees (workspace_id, task_id, user_id) values ($1, $2, $3)", [wsB, own.task, ids.member], "task_assignees_member_fk"],
      ["insert into task_assignees (workspace_id, task_id, user_id) values ($1, $2, $3)", [wsB, task, ids.other], "task_assignees_task_fk"],
      ["insert into columns (workspace_id, board_id, name, position) values ($1, $2, 'x', 'b1')", [wsB, board], "columns_board_fk"],
      ["insert into tasks (workspace_id, board_id, column_id, title, position, created_by) values ($1, $2, $3, 'x', 'b1', $4)", [wsB, board, cols[0], ids.other], "tasks_board_fk"],
      ["insert into task_labels (workspace_id, task_id, label_id) values ($1, $2, $3)", [wsB, own.task, label], "task_labels_label_fk"],
      ["insert into task_labels (workspace_id, task_id, label_id) values ($1, $2, $3)", [wsB, task, label], "task_labels_task_fk"],
      ["insert into comments (workspace_id, task_id, author_id, body) values ($1, $2, $3, 'x')", [wsB, task, ids.other], "comments_task_fk"],
    ];
    for (const [text, params, constraint] of attempts) {
      await expect(raw("other", wsB, (c) => c.query(text, params)), text).rejects.toMatchObject(["tasks_column_fk","task_labels_label_fk"].includes(constraint) ? {code:"23503",constraint} : DENIED);
    }
  });

  it("refuses a column from another board in the same workspace", async () => {
    const [task] = await add("Task");
    await run("admin", (ctx) => createBoard(ctx, { name: "Ops", key: "OPS" }));
    const other = await run("admin", async (ctx) => (await listColumns(ctx, (await findBoard(ctx, "OPS"))!.id))[0]!.id);
    await expect(move(task!.id, other, null, null)).rejects.toMatchObject({ constraint: "tasks_column_fk" });
  });
});

describe("roles", () => {
  it("lets viewers read everything and write nothing", async () => {
    const { task, label, comment } = await populate();
    expect((await run("viewer", (ctx) => loadTask(ctx, board, 1)))?.comments).toHaveLength(1);
    await raw("viewer", wsA, async (c) => {
      for (const table of TABLES) {
        expect((await c.query(`select 1 from ${table}`)).rowCount, table).toBeGreaterThan(0);
        expect((await c.query(`delete from ${table}`)).rowCount, table).toBe(0);
      }
      for (const text of ["boards set name = 'x'", "columns set name = 'x'", "tasks set title = 'x'", "labels set name = 'x'", "comments set body = 'x'"]) {
        expect((await c.query(`update ${text}`)).rowCount, text).toBe(0);
      }
    });
    for (const [text, params] of [
      ["insert into tasks (workspace_id, board_id, column_id, title, position, created_by) values ($1, $2, $3, 'x', 'b1', $4)", [wsA, board, cols[1], ids.viewer]],
      ["insert into task_assignees (workspace_id, task_id, user_id) values ($1, $2, $3)", [wsA, task, ids.member]],
      ["insert into comments (workspace_id, task_id, author_id, body) values ($1, $2, $3, 'x')", [wsA, task, ids.viewer]],
    ] as const) {
      await expect(raw("viewer", wsA, (c) => c.query(text, [...params]))).rejects.toMatchObject(DENIED);
    }
    const refused: ((ctx: WorkspaceContext) => Promise<unknown>)[] = [
      (ctx) => createTask(ctx, { columnId: cols[0]!, title: "x" }),
      (ctx) => assign(ctx, { taskId: task, userId: ids.viewer, assigned: false }),
      (ctx) => moveTask(ctx, { taskId: task, columnId: cols[1]!, aboveId: null, belowId: null }),
      (ctx) => editTask(ctx, { taskId: task, title: "x" }),
      (ctx) => editDescription(ctx, { taskId: task, description: "x", version: 1, mentions: [] }),
      (ctx) => setLabel(ctx, { taskId: task, labelId: label, on: true }),
      (ctx) => archiveTask(ctx, { taskId: task }),
      (ctx) => addComment(ctx, { taskId: task, body: "x", mentions: [] }),
      (ctx) => deleteComment(ctx, { commentId: comment }),
      (ctx) => createColumn(ctx, { boardId: board, name: "x" }),
    ];
    for (const attempt of refused) await expect(run("viewer", attempt)).rejects.toBeInstanceOf(UserError);
  });

  it("lets members work on tasks but not manage boards, columns or labels, or delete tasks", async () => {
    await populate();
    await raw("member", wsA, async (c) => {
      for (const table of ["boards", "columns", "tasks", "labels"]) {
        expect((await c.query(`delete from ${table}`)).rowCount, table).toBe(0);
      }
      for (const table of ["boards", "columns", "labels"]) {
        expect((await c.query(`update ${table} set name = 'x'`)).rowCount, table).toBe(0);
      }
      expect((await c.query("update tasks set title = 'Changed'")).rowCount).toBe(1);
    });
    await expect(
      raw("member", wsA, (c) => c.query("insert into labels (workspace_id, name, color) values ($1, 'x', 'plum')", [wsA])),
    ).rejects.toMatchObject(DENIED);
  });

  it("protects comments by author, and admins may only delete them", async () => {
    const { comment } = await populate();
    await expect(run("admin", (ctx) => editComment(ctx, { commentId: comment, body: "Forged", mentions: [] }))).rejects.toThrow("only your own");
    await raw("admin", wsA, async (c) => expect((await c.query("update comments set body = 'x'")).rowCount).toBe(0));
    await expect(
      raw("admin", wsA, (c) => c.query("insert into comments (workspace_id, task_id, author_id, body) select workspace_id, task_id, author_id, 'x' from comments")),
    ).rejects.toMatchObject(DENIED);
    await run("member", (ctx) => editComment(ctx, { commentId: comment, body: "Edited", mentions: [] }));
    expect((await run("viewer", (ctx) => loadTask(ctx, board, 1)))?.comments[0]).toMatchObject({ body: "Edited", edited: true });
    await run("admin", (ctx) => deleteComment(ctx, { commentId: comment }));
    expect((await owner.query("select 1 from comments")).rowCount).toBe(0);
  });

  it("fixes workspace, board, number, key and authorship after creation", async () => {
    await populate();
    for (const text of [
      "tasks set workspace_id = workspace_id", "tasks set board_id = board_id", "tasks set number = 9", "tasks set created_by = created_by",
      "boards set key = 'NEW'", "boards set next_task_number = 1", "comments set author_id = author_id", "comments set author_name = 'x'",
    ]) {
      await expect(raw("admin", wsA, (c) => c.query(`update ${text}`)), text).rejects.toMatchObject(DENIED);
    }
  });
});

describe("ordering", () => {
  it("adds to the end, and moves to the start, middle, end and an empty column", async () => {
    const [a, b, c, d] = await add("a", "b", "c", "d");
    expect(await titles(cols[0]!)).toEqual(["a", "b", "c", "d"]);
    await move(d!.id, cols[0]!, null, a!.id);
    expect(await titles(cols[0]!)).toEqual(["d", "a", "b", "c"]);
    await move(d!.id, cols[0]!, a!.id, b!.id);
    expect(await titles(cols[0]!)).toEqual(["a", "d", "b", "c"]);
    await move(a!.id, cols[0]!, c!.id, null);
    expect(await titles(cols[0]!)).toEqual(["d", "b", "c", "a"]);
    await move(b!.id, cols[1]!, null, null);
    await move(c!.id, cols[1]!, null, b!.id);
    expect([await titles(cols[0]!), await titles(cols[1]!)]).toEqual([["d", "a"], ["c", "b"]]);
  });

  it("changes exactly one row per move", async () => {
    const [a, , , d] = await add("a", "b", "c", "d");
    const versions = async () =>
      new Map((await owner.query("select id, xmin::text || ctid::text as v from tasks")).rows.map((r) => [r.id, r.v]));
    const before = await versions();
    await move(d!.id, cols[0]!, a!.id, null);
    const after = await versions();
    expect([...after].filter(([id, v]) => before.get(id) !== v).map(([id]) => id)).toEqual([d!.id]);
  });

  it("keeps order through many inserts at one spot", async () => {
    const [first, ...rest] = await add("first", ...Array.from({ length: 60 }, (_, i) => `t${i}`));
    for (const task of rest) await move(task.id, cols[0]!, first!.id, null);
    expect(await titles(cols[0]!)).toEqual(["first", ...rest.map((t) => t.title).reverse()]);
  });

  it("sorts by byte, not by language", async () => {
    // 'Zz' < 'a0' by byte; en_US would reverse them.
    const { rows } = await owner.query("select table_name, collation_name from information_schema.columns where column_name = 'position' and table_schema = 'public' order by 1");
    expect(rows).toEqual(["boards", "columns", "page_columns", "page_rows", "pages", "tasks"].map((table_name) => ({ table_name, collation_name: "C" })));
  });

  it("places simultaneous moves to the same spot without losing any", async () => {
    const [a, b, ...movers] = await add("a", "b", "m1", "m2", "m3", "m4");
    await Promise.all(movers.map((m) => move(m.id, cols[0]!, a!.id, b!.id)));
    const order = await titles(cols[0]!);
    expect(order[0]).toBe("a");
    expect(order[5]).toBe("b");
    expect(new Set(order).size).toBe(6);
  });

  it("gives simultaneous new tasks distinct numbers and places", async () => {
    const created = await Promise.all(
      Array.from({ length: 8 }, (_, i) => run("member", (ctx) => createTask(ctx, { columnId: cols[0]!, title: `n${i}` }))),
    );
    const keys = created.map(({ key }) => key);
    expect(new Set(keys).size).toBe(8);
    expect(keys).toContain("WEB-8");
    expect(await titles(cols[0]!)).toHaveLength(8);
  });

  it("falls back sensibly when a neighbour has gone", async () => {
    const [a, b, c] = await add("a", "b", "c");
    await run("member", (ctx) => archiveTask(ctx, { taskId: a!.id }));
    await move(c!.id, cols[0]!, a!.id, b!.id);
    expect(await titles(cols[0]!)).toEqual(["c", "b"]);
  });

  it("orders boards and columns the same way", async () => {
    await run("admin", (ctx) => createBoard(ctx, { name: "Ops", key: "OPS" }));
    const ops = (await run("admin", (ctx) => findBoard(ctx, "OPS")))!.id;
    await run("admin", (ctx) => moveBoard(ctx, { boardId: ops, direction: "up" }));
    await run("admin", (ctx) => moveBoard(ctx, { boardId: ops, direction: "up" }));
    expect((await run("viewer", listBoards)).map((b) => b.key)).toEqual(["OPS", "WEB"]);
    await run("admin", (ctx) => moveColumn(ctx, { columnId: cols[2]!, aboveId: null, belowId: cols[0]! }));
    await run("admin", (ctx) => renameColumn(ctx, { columnId: cols[2]!, name: "Shipped" }));
    expect((await run("viewer", (ctx) => listColumns(ctx, board))).map((c) => c.name)).toEqual(["Shipped", "To do", "In progress"]);
  });
});

describe("tasks", () => {
  it("refuses a stale description and keeps the newer one", async () => {
    const [task] = await add("Task");
    const save = (who: Who, description: string, version: number) =>
      run(who, (ctx) => editDescription(ctx, { taskId: task!.id, description, version, mentions: [] }));
    expect(await save("member", "First", 1)).toBe(true);
    expect(await save("admin", "Stale", 1)).toBe(false);
    expect(await run("viewer", (ctx) => loadTask(ctx, board, 1))).toMatchObject({ description: "First", descriptionVersion: 2 });
    const race = await Promise.all([save("member", "x", 2), save("admin", "y", 2)]);
    expect(race.sort()).toEqual([false, true]);
  });

  it("edits only the fields given", async () => {
    const [task] = await add("Task");
    await run("member", (ctx) => editTask(ctx, { taskId: task!.id, dueDate: "2027-01-31", priority: "urgent" }));
    await run("member", (ctx) => editTask(ctx, { taskId: task!.id, dueDate: null }));
    expect((await cards())[0]).toMatchObject({ title: "Task", dueDate: null, priority: "urgent" });
  });

  it("keeps every assignee when several people change them at once", async () => {
    const [task] = await add("Task");
    const set = (who: Who, userId: string, assigned: boolean) => run(who, (ctx) => assign(ctx, { taskId: task!.id, userId, assigned }));
    await Promise.all([set("admin", ids.admin, true), set("member", ids.member, true), set("admin", ids.viewer, true), set("member", ids.viewer, true)]);
    const shown = async () => [(await cards())[0]!.assigneeIds, (await run("viewer", (ctx) => loadTask(ctx, board, 1)))!.assigneeIds].map((all) => all.toSorted());
    const all = [ids.admin, ids.member, ids.viewer].toSorted();
    expect(await shown()).toEqual([all, all]);
    await Promise.all([set("admin", ids.member, false), set("member", ids.member, false), set("member", ids.admin, false)]);
    expect(await shown()).toEqual([[ids.viewer], [ids.viewer]]);
  });

  it("explains an assignee who is not in the workspace", async () => {
    const [task] = await add("Task");
    const error: unknown = await run("member", (ctx) => assign(ctx, { taskId: task!.id, userId: ids.other, assigned: true })).catch((e: unknown) => e);
    expect(taskError(error)).toBeInstanceOf(UserError);
  });

  it("clears a removed member's assignments but keeps their tasks and named comments", async () => {
    const { task: taskId } = await populate();
    await run("admin", (ctx) => assign(ctx, { taskId, userId: ids.member, assigned: true }));
    await run("admin", (ctx) => assign(ctx, { taskId, userId: ids.viewer, assigned: true }));
    await owner.query("delete from memberships where user_id = $1", [ids.member]);
    const task = await run("admin", (ctx) => loadTask(ctx, board, 1));
    expect(task).toMatchObject({ assigneeIds: [ids.viewer], comments: [{ author: "member" }] });
  });

  it("shows only my unfinished, non-archived assignments on Home", async () => {
    const [a, b, c] = await add("active", "done", "archived", "unassigned");
    for (const task of [a!, b!, c!]) {
      await run("admin", (ctx) => assign(ctx, { taskId: task.id, userId: ids.viewer, assigned: true }));
    }
    await run("admin", (ctx) => assign(ctx, { taskId: a!.id, userId: ids.member, assigned: true }));
    await move(b!.id, cols[2]!, null, null);
    await run("member", (ctx) => archiveTask(ctx, { taskId: c!.id }));
    expect(await run("viewer", listMyTasks)).toMatchObject([{ title: "active" }]);
    expect(await run("member", listMyTasks)).toMatchObject([{ title: "active" }]);
    expect(await run("admin", listMyTasks)).toEqual([]);
  });

  it("archives, restores to the end, and lets only admins delete", async () => {
    const [a, b] = await add("a", "b");
    await run("member", (ctx) => archiveTask(ctx, { taskId: a!.id }));
    await add("c");
    expect(await titles(cols[0]!)).toEqual(["b", "c"]);
    expect((await run("viewer", (ctx) => listCards(ctx, board, true))).map((t) => t.title)).toEqual(["a"]);
    await run("member", (ctx) => restoreTask(ctx, { taskId: a!.id }));
    expect(await titles(cols[0]!)).toEqual(["b", "c", "a"]);
    await expect(run("member", (ctx) => deleteTask(ctx, { taskId: b!.id }))).rejects.toThrow("Only board admins");
    await run("admin", (ctx) => deleteTask(ctx, { taskId: b!.id }));
    expect(await titles(cols[0]!)).toEqual(["c", "a"]);
  });
});

describe("undoing", () => {
  it("takes a change back only while nobody has changed it again", async () => {
    const [a] = await add("a");
    const taskId = a!.id;
    await run("member", (ctx) => editTask(ctx, { taskId, title: "b", priority: "high", dueDate: "2030-01-02" }));
    await run("member", (ctx) => editTask(ctx, { taskId, title: "a", expected: { title: "b" } }));
    await run("member", (ctx) => editTask(ctx, { taskId, dueDate: null, expected: { dueDate: "2030-01-02" } }));
    await run("member", (ctx) => editTask(ctx, { taskId, dueDate: "2030-01-02", expected: { dueDate: null } }));
    await run("admin", (ctx) => editTask(ctx, { taskId, priority: "urgent" }));
    await expect(
      run("member", (ctx) => editTask(ctx, { taskId, priority: "none", expected: { priority: "high" } })),
    ).rejects.toThrow("changed again since");
    expect(await run("member", (ctx) => loadTask(ctx, board, a!.number))).toMatchObject({
      title: "a",
      priority: "urgent",
      dueDate: "2030-01-02",
    });

    await move(taskId, cols[1]!, null, null);
    await run("admin", (ctx) => moveTask(ctx, { taskId, columnId: cols[2]!, aboveId: null, belowId: null }));
    const back = { taskId, columnId: cols[0]!, aboveId: null, belowId: null };
    await expect(run("member", (ctx) => moveTask(ctx, { ...back, fromColumnId: cols[1]! }))).rejects.toThrow("changed again since");
    await run("member", (ctx) => moveTask(ctx, { ...back, fromColumnId: cols[2]! }));
    expect(await titles(cols[0]!)).toEqual(["a"]);
    await run("admin", (ctx) => deleteTask(ctx, { taskId }));
    await expect(run("member", (ctx) => editTask(ctx, { taskId, title: "x", expected: { title: "a" } }))).rejects.toThrow("no longer exists");
  });

  it("puts an archived task back in its place, unless someone already restored it", async () => {
    const [a, b, c] = await add("a", "b", "c");
    const restore = () => run("member", (ctx) => restoreTask(ctx, { taskId: b!.id, aboveId: a!.id, belowId: c!.id }));
    await run("member", (ctx) => archiveTask(ctx, { taskId: b!.id }));
    await restore();
    expect(await titles(cols[0]!)).toEqual(["a", "b", "c"]);
    await move(b!.id, cols[0]!, c!.id, null);
    await restore();
    expect(await titles(cols[0]!)).toEqual(["a", "c", "b"]);
  });

  it("changes one label and leaves the others", async () => {
    const { task, label } = await populate();
    await run("admin", (ctx) => createLabel(ctx, { name: "Copy", color: "kelp" }));
    const other = (await run("admin", listLabels)).find(({ name }) => name === "Copy")!.id;
    await run("admin", (ctx) => setLabel(ctx, { taskId: task, labelId: other, on: true }));
    await run("member", (ctx) => setLabel(ctx, { taskId: task, labelId: label, on: false }));
    expect((await cards()).find(({ id }) => id === task)?.labelIds).toEqual([other]);
  });
});

describe("changing several tasks", () => {
  const end = { aboveId: null, belowId: null };
  const edit = (edits: Parameters<typeof editTasks>[1]["edits"], who: Who = "member") =>
    run(who, (ctx) => editTasks(ctx, { boardId: board, edits }));

  it("does what the screen shows, and undo puts everything back", async () => {
    await add("a", "b", "c", "d", "e");
    const label = await run("admin", async (ctx) => {
      await createLabel(ctx, { name: "Bulk", color: "kelp" });
      return (await listLabels(ctx)).find(({ name }) => name === "Bulk")!.id;
    });
    const [a, , c] = await cards();
    await run("member", (ctx) => editTask(ctx, { taskId: a!.id, priority: "low", dueDate: "2030-01-01" }));
    await move(c!.id, cols[1]!, null, null);
    const before = await cards();
    const plain = (list: TaskCard[]) =>
      cols.map((id) => list.filter((one) => one.columnId === id).map((one) => ({ ...one, assigneeIds: [...one.assigneeIds].sort() })));
    const chosen = before.filter(({ title }) => title !== "b");
    const changes: BulkChange[] = [
      { priority: "urgent" },
      { dueDate: "2031-02-03" },
      { userId: ids.admin, assigned: true },
      { labelId: label, on: true },
      { columnId: cols[2]!, ...end },
      { archived: true },
    ];
    for (const change of changes) {
      const edits = [{ taskIds: chosen.map(({ id }) => id), change }];
      expect(await edit(edits)).toBe(0);
      expect(plain(await cards())).toEqual(plain(applyEdits(before, chosen, edits)));
      expect(await edit(reverseEdits(chosen, change, before))).toBe(0);
      expect(plain(await cards())).toEqual(plain(before));
    }
  });

  it("undoes only what nobody has changed again, and says how many it left", async () => {
    const all = await add("a", "b", "c");
    const taskIds = all.map(({ id }) => id);
    const change = { priority: "high" } as const;
    await edit([{ taskIds, change }]);
    await run("admin", (ctx) => editTask(ctx, { taskId: taskIds[1]!, priority: "urgent" }));
    const back = [{ taskIds, change: { priority: "none" } as const, undoing: change }];
    expect(await edit(back)).toBe(1);
    expect((await cards()).map(({ priority }) => priority)).toEqual(["none", "urgent", "none"]);
    await expect(edit(back)).rejects.toThrow("changed again since");

    const moved = { columnId: cols[1]!, ...end };
    await edit([{ taskIds, change: moved }]);
    await move(taskIds[0]!, cols[2]!, null, null);
    expect(await edit([{ taskIds, change: { columnId: cols[0]!, ...end }, undoing: moved }])).toBe(1);
    expect(await titles(cols[0]!)).toEqual(["b", "c"]);
    expect(await titles(cols[2]!)).toEqual(["a"]);
  });

  it("changes all or none", async () => {
    const taskIds = (await add("a", "b")).map(({ id }) => id);
    const gone = "00000000-0000-4000-8000-000000000000";
    await expect(
      edit([{ taskIds, change: { priority: "high" } }, { taskIds, change: { columnId: gone, ...end } }]),
    ).rejects.toThrow();
    expect((await cards()).map(({ priority }) => priority)).toEqual(["none", "none"]);
    await expect(edit([{ taskIds: [gone], change: { priority: "high" } }])).rejects.toThrow("no longer exist");
    // One that has been deleted does not hold up the rest.
    await edit([{ taskIds: [...taskIds, gone], change: { priority: "high" } }]);
    expect((await cards()).map(({ priority }) => priority)).toEqual(["high", "high"]);
  });

  it("keeps out viewers, other workspaces and oversized requests", async () => {
    const taskIds = (await add("a", "b")).map(({ id }) => id);
    const edits = [{ taskIds, change: { archived: true } as const }];
    await expect(edit(edits, "viewer")).rejects.toThrow("Viewers");
    await expect(edit(edits, "other")).rejects.toThrow("no longer exist");
    expect(await cards()).toHaveLength(2);
    const ofSize = (n: number) => editTasksInput.safeParse({ boardId: board, edits: [{ ...edits[0]!, taskIds: Array(n).fill(taskIds[0]) }] });
    expect(ofSize(1000).success).toBe(true);
    expect(ofSize(1001).success).toBe(false);
  });

  it("survives everyone moving the same tasks at once", async () => {
    const taskIds = (await add("a", "b", "c", "d")).map(({ id }) => id);
    await Promise.all([
      ...cols.map((columnId, i) => edit([{ taskIds: i % 2 ? taskIds : taskIds.toReversed(), change: { columnId, ...end } }], i % 2 ? "admin" : "member")),
      ...taskIds.map((id) => move(id, cols[1]!, null, null)),
    ]);
    expect(await cards()).toHaveLength(4);
  });
});

describe("saved filters", () => {
  const urgent = { assignees: [], labels: [], priorities: ["urgent" as const], due: null };
  const week = { ...urgent, priorities: [], due: "week" as const };
  const save = (who: Who, name: string, filters: typeof urgent | typeof week = urgent) =>
    run(who, (ctx) => saveFilter(ctx, { boardId: board, name, filters }));
  const list = (who: Who) => run(who, (ctx) => listSavedFilters(ctx, board));

  it("belong to one person, viewers included", async () => {
    await save("viewer", "Mine");
    await save("member", "Mine", week);
    expect(await list("viewer")).toEqual([{ name: "Mine", filters: urgent }]);
    expect(await list("member")).toEqual([{ name: "Mine", filters: week }]);
    expect(await list("admin")).toEqual([]);
    await run("admin", (ctx) => deleteFilter(ctx, { boardId: board, name: "Mine" }));
    expect(await list("viewer")).toHaveLength(1);
  });

  it("stay private even if application code forgets to check", async () => {
    await save("member", "Mine");
    expect((await raw("admin", wsA, (c) => c.query("select * from saved_filters"))).rows).toEqual([]);
    expect((await raw("other", wsB, (c) => c.query("select * from saved_filters"))).rows).toEqual([]);
    expect((await raw("admin", wsA, (c) => c.query("delete from saved_filters"))).rowCount).toBe(0);
    const insert = "insert into saved_filters (workspace_id, board_id, user_id, name, filters) values ($1, $2, $3, 'x', '{}')";
    await expect(raw("admin", wsA, (c) => c.query(insert, [wsA, board, ids.member]))).rejects.toMatchObject(DENIED);
    await expect(raw("other", wsA, (c) => c.query(insert, [wsA, board, ids.other]))).rejects.toMatchObject(DENIED);
    await expect(raw("member", wsA, (c) => c.query("update saved_filters set name = 'y'"))).rejects.toMatchObject(DENIED);
  });

  it("are replaced by name, and limited in number", async () => {
    await save("member", "My week");
    await save("member", "MY WEEK", week);
    expect(await list("member")).toEqual([{ name: "MY WEEK", filters: week }]);
    for (let i = 1; i < 50; i += 1) await save("member", `f${i}`);
    await expect(save("member", "one more")).rejects.toThrow("Delete one first");
    await save("member", "f1", week);
    expect(await list("member")).toHaveLength(50);
  });

  it("cannot reach another workspace's board, and refuse nonsense", async () => {
    const error = await save("other", "x").catch((e: unknown) => savedFilterError(e));
    expect(error).toBeInstanceOf(UserError);
    const valid = (filters: unknown) => saveFilterInput.safeParse({ boardId: board, name: "x", filters }).success;
    expect(valid(urgent)).toBe(true);
    expect(valid({ ...urgent, priorities: [] })).toBe(false);
    expect(valid({ ...urgent, assignees: ["<script>"] })).toBe(false);
  });

  it("go when the person leaves or the board is deleted", async () => {
    await save("member", "x");
    await save("viewer", "x");
    await owner.query("delete from memberships where user_id = $1", [ids.member]);
    expect((await owner.query("select user_id from saved_filters")).rows).toEqual([{ user_id: ids.viewer }]);
    await owner.query("delete from boards where id = $1", [board]);
    expect((await owner.query("select 1 from saved_filters")).rows).toEqual([]);
  });
});

describe("removing columns and boards", () => {
  it("moves a column's tasks to the chosen column in order, archived ones too", async () => {
    const [, b, c] = await add("a", "b", "c");
    await move(c!.id, cols[1]!, null, null);
    await run("member", (ctx) => archiveTask(ctx, { taskId: b!.id }));
    const remove = (destinationId: string | null) => run("admin", (ctx) => deleteColumn(ctx, { columnId: cols[0]!, destinationId }));
    await expect(remove(null)).rejects.toThrow("Choose which column");
    await expect(remove(cols[0]!)).rejects.toThrow("Choose which column");
    await remove(cols[1]!);
    expect(await titles(cols[1]!)).toEqual(["c", "a"]);
    await run("member", (ctx) => restoreTask(ctx, { taskId: b!.id }));
    expect(await titles(cols[1]!)).toEqual(["c", "a", "b"]);
  });

  it("never deadlocks when tasks move out of a column being deleted", async () => {
    for (let round = 0; round < 10; round++) {
      await run("admin", (ctx) => createColumn(ctx, { boardId: board, name: `Doomed ${round}` }));
      const doomed = (await run("admin", (ctx) => listColumns(ctx, board))).at(-1)!.id;
      const names = Array.from({ length: 6 }, (_, i) => `R${round} T${i}`);
      const added = await add(...names);
      for (const task of added) await move(task.id, doomed, null, null);
      await Promise.all([
        run("admin", (ctx) => deleteColumn(ctx, { columnId: doomed, destinationId: cols[1]! })),
        ...added.map((task) => move(task.id, cols[2]!, null, null)),
      ]);
      expect((await cards()).filter(({ title }) => names.includes(title))).toHaveLength(6);
    }
  }, 30_000);

  it("never deadlocks when a label is deleted while people apply it", async () => {
    const tasks = await add("L0", "L1", "L2", "L3", "L4", "L5");
    for (let round = 0; round < 10; round++) {
      await run("admin", (ctx) => createLabel(ctx, { name: `Label ${round}`, color: "kelp" }));
      const labelId = (await run("admin", listLabels)).find(({ name }) => name === `Label ${round}`)!.id;
      const apply = () =>
        tasks.map((task) => run("member", (ctx) => setLabel(ctx, { taskId: task.id, labelId, on: true })));
      await Promise.all(apply());
      await Promise.all([...apply(), run("admin", (ctx) => deleteLabel(ctx, { labelId }))]);
      expect((await cards()).flatMap((card) => card.labelIds)).toEqual([]);
    }
  }, 30_000);

  it("keeps at least one column, even if two are deleted at once", async () => {
    await run("admin", (ctx) => deleteColumn(ctx, { columnId: cols[2]!, destinationId: null }));
    const results = await Promise.allSettled(
      [cols[0]!, cols[1]!].map((columnId) => run("admin", (ctx) => deleteColumn(ctx, { columnId, destinationId: null }))),
    );
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await run("admin", (ctx) => listColumns(ctx, board))).toHaveLength(1);
  });

  it("deletes a board and its contents only after its key is typed", async () => {
    await populate();
    await expect(run("admin", (ctx) => deleteBoard(ctx, { boardId: board, confirmation: "SEC" }))).rejects.toThrow("Type WEB");
    await run("admin", (ctx) => deleteBoard(ctx, { boardId: board, confirmation: "web" }));
    expect((await owner.query("select 1 from tasks where workspace_id = $1", [wsA])).rowCount).toBe(0);
    expect(await run("other", listBoards)).toHaveLength(1);
  });

  it("explains duplicate board keys", async () => {
    const error: unknown = await run("admin", (ctx) => createBoard(ctx, { name: "Again", key: "WEB" })).catch((e: unknown) => e);
    expect(boardError(error)).toBeInstanceOf(UserError);
  });
});


describe("board access", () => {
  it("resolves every role on both kinds of board", async () => {
    for (const visibility of ["workspace", "restricted"] as const) {
      await run("admin", (ctx) => setVisibility(ctx, { boardId: board, visibility }));
      for (const who of ["member", "viewer"] as const) {
        for (const role of ["admin", "viewer", "member", null] as const) {
          await run("admin", (ctx) => setBoardMember(ctx, { boardId: board, userId: ids[who], role }));
          expect(await run(who, (ctx) => boardRole(ctx, board))).toBe(
            role ?? (visibility === "workspace" ? who : null),
          );
          expect(await run("admin", (ctx) => boardRole(ctx, board))).toBe("admin");
          expect(await run("other", (ctx) => boardRole(ctx, board))).toBeNull();
        }
      }
    }
  });
  it("serializes competing grants and drops them on workspace removal", async () => {
    await Promise.all(
      (["admin", "member"] as const).map((role) =>
        run("admin", (ctx) => setBoardMember(ctx, { boardId: board, userId: ids.viewer, role })),
      ),
    );
    expect(["admin", "member"]).toContain(await run("viewer", (ctx) => boardRole(ctx, board)));
    await owner.query("delete from memberships where user_id=$1", [ids.viewer]);
    await owner.query("insert into memberships(workspace_id,user_id,role) values($1,$2,'viewer')", [wsA, ids.viewer]);
    expect(await run("viewer", (ctx) => boardRole(ctx, board))).toBe("viewer");
  });
  it("protects visibility, sidebar order and deletion even for a board admin using SQL", async () => {
    await run("admin", (ctx) => setBoardMember(ctx, { boardId: board, userId: ids.viewer, role: "admin" }));
    for (const update of ["visibility='restricted'", "position='b2'"]) {
      await expect(
        raw("viewer", wsA, (c) => c.query("update boards set " + update + " where id=$1", [board])),
      ).rejects.toMatchObject(DENIED);
    }
    expect((await raw("viewer", wsA, (c) => c.query("delete from boards where id=$1", [board]))).rowCount).toBe(0);
  });
  it("delegates one board and revokes access across tasks and assignments", async () => {
    const [task] = await add("Hidden");
    const set = (who: Who, target: Who, role: "admin" | "member" | "viewer" | null) =>
      run(who, (ctx) => setBoardMember(ctx, { boardId: board, userId: ids[target], role }));
    await set("admin", "viewer", "admin");
    await set("viewer", "member", "viewer");
    await expect(run("member", (ctx) => createTask(ctx, { columnId: cols[0]!, title: "blocked" }))).rejects.toThrow(
      "Viewers",
    );
    await expect(set("viewer", "admin", "viewer")).rejects.toThrow();
    await expect(
      run("viewer", (ctx) => setVisibility(ctx, { boardId: board, visibility: "restricted" })),
    ).rejects.toThrow();
    await run("viewer", (ctx) => createColumn(ctx, { boardId: board, name: "Review" }));
    await run("admin", (ctx) => setVisibility(ctx, { boardId: board, visibility: "restricted" }));
    await run("viewer", (ctx) => assign(ctx, { taskId: task!.id, userId: ids.member, assigned: true }));
    await set("viewer", "member", null);
    expect(await cards("member")).toEqual([]);
    expect(await run("member", (ctx) => searchTasks(ctx, "Hidden"))).toEqual([]);
    expect((await owner.query("select id from notifications where recipient_id=$1", [ids.member])).rowCount).toBe(0);
    expect(await run("member", listBoards)).toEqual([]);
    expect(await run("admin", (ctx) => boardRole(ctx, board))).toBe("admin");
    expect((await cards())[0]!.assigneeIds).toEqual([]);
    await set("viewer", "member", "member");
    expect(await cards("member")).toHaveLength(1);
    await set("admin", "viewer", null);
    expect(await cards("viewer")).toEqual([]);
  });
});

describe("board memory", () => {
  it("lets admins and members edit, keeps viewers read-only, and handles conflicts", async () => {
    expect(await run("member", (ctx) => loadBoardMemory(ctx, board))).toEqual({ content: "", version: 0 });
    const first = await run("member", (ctx) =>
      saveBoardMemory(ctx, { boardId: board, content: "- Stack: Next.js", expectedVersion: 0 }),
    );
    expect(first).toEqual({ conflict: false, memory: { content: "- Stack: Next.js", version: 1 } });

    expect(await run("viewer", (ctx) => loadBoardMemory(ctx, board))).toEqual(first.memory);
    await expect(
      run("viewer", (ctx) => saveBoardMemory(ctx, { boardId: board, content: "Nope", expectedVersion: 1 })),
    ).rejects.toThrow("Viewers");
    await expect(
      run("viewer", (ctx) => appendBoardMemory(ctx, { boardId: board, entry: "Nope" })),
    ).rejects.toThrow("Viewers");

    const stale = await run("admin", (ctx) =>
      saveBoardMemory(ctx, { boardId: board, content: "Overwrite", expectedVersion: 0 }),
    );
    expect(stale).toEqual({ conflict: true, memory: first.memory });

    const appended = await run("admin", (ctx) =>
      appendBoardMemory(ctx, { boardId: board, entry: "Ready means copy approved" }),
    );
    expect(appended).toEqual({
      content: "- Stack: Next.js\n- Ready means copy approved",
      version: 2,
    });

    await expect(run("member", ctx => appendBoardMemory(ctx, {
      boardId: board, entry: "Build first", destination: {index: 0, version: 1},
    }))).rejects.toThrow("Memory changed");
    await expect(run("member", ctx => appendBoardMemory(ctx, {
      boardId: board, entry: "Stack: Next.js",
    }))).rejects.toThrow("already in memory");
    await expect(run("member", ctx => appendBoardMemory(ctx, {
      boardId: board, entry: "Build first", destination: {index: 0, version: 2},
    }))).resolves.toMatchObject({version: 3, content: appended.content + "\n- Build first"});

    // Rejects viewer raw SQL mutations and updated_by spoofing.
    await expect(
      raw("viewer", wsA, (c) =>
        c.query(
          "insert into board_memories (workspace_id, board_id, content, version, updated_by) values ($1, $2, 'x', 1, $3)",
          [wsA, board, ids.viewer],
        ),
      ),
    ).rejects.toMatchObject(DENIED);
    expect(
      (await raw("viewer", wsA, (c) => c.query("update board_memories set content = 'x' where board_id = $1", [board])))
        .rowCount,
    ).toBe(0);
    expect(
      (await raw("viewer", wsA, (c) => c.query("delete from board_memories where board_id = $1", [board]))).rowCount,
    ).toBe(0);
    await expect(
      raw("member", wsA, (c) =>
        c.query("update board_memories set updated_by = $1 where board_id = $2", [ids.admin, board]),
      ),
    ).rejects.toMatchObject(DENIED);
  });

  it("isolates restricted boards and workspaces, prevents moving rows, enforces size limit, and cascades deletes", async () => {
    await run("admin", (ctx) =>
      saveBoardMemory(ctx, { boardId: board, content: "a".repeat(9_950), expectedVersion: 0 }),
    );
    await expect(
      run("member", (ctx) => appendBoardMemory(ctx, { boardId: board, entry: "b".repeat(100) })),
    ).rejects.toThrow("full");

    await run("admin", (ctx) => setVisibility(ctx, { boardId: board, visibility: "restricted" }));
    expect(await run("member", (ctx) => loadBoardMemory(ctx, board))).toEqual({ content: "", version: 0 });
    await expect(
      run("member", (ctx) => saveBoardMemory(ctx, { boardId: board, content: "Nope", expectedVersion: 0 })),
    ).rejects.toThrow("no longer exists");

    // Cross-workspace isolation and immutable keys.
    expect((await raw("other", wsB, (c) => c.query("select 1 from board_memories where board_id = $1", [board]))).rowCount).toBe(0);
    expect((await raw("other", wsB, (c) => c.query("update board_memories set content = 'x' where board_id = $1", [board]))).rowCount).toBe(0);
    await expect(
      raw("admin", wsA, (c) => c.query("update board_memories set workspace_id = $1 where board_id = $2", [wsB, board])),
    ).rejects.toMatchObject(DENIED);
    await expect(
      raw("admin", wsA, (c) => c.query("update board_memories set board_id = $1 where board_id = $2", [wsB, board])),
    ).rejects.toMatchObject(DENIED);

    await run("admin", (ctx) => deleteBoard(ctx, { boardId: board, confirmation: "WEB" }));
    expect((await owner.query("select 1 from board_memories where board_id = $1", [board])).rowCount).toBe(0);
  });
});

describe("board guests", () => {
  const email = "other@x.test";
  const invite = (boardId?: string) => run("admin", (ctx) => inviteMember(ctx, { email, boardId, role: "member" }));
  const join = (token: string) => tenant.withUser(ids.other, (db) => acceptInvitation(db, token));
  const guest = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => tenant.withWorkspace(ids.other, "alpha", fn);

  it("resends only the selected pending invitation and rejects stale requests", async () => {
    const original = await invite(board);
    const [pending] = await run("admin", ctx => listInvitations(ctx, "all"));
    const resend = (ctx: WorkspaceContext) => resendInvitation(ctx, { invitationId: pending!.id });
    await expect(run("other", resend)).rejects.toThrow(/no longer pending/);
    await expect(run("member", resend)).rejects.toThrow(/workspace admins/);
    const results = await Promise.allSettled([run("admin", resend), run("admin", resend)]);
    const success = results.find(result => result.status === "fulfilled");
    expect(success?.value).toMatchObject({ email, role: "member", boardId: board });
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(await join(original)).toBeNull();
    expect(await join(success!.value.token)).toBe("alpha/b/WEB");
    const [accepted] = (await owner.query("select id from invitations where accepted_at is not null")).rows;
    await expect(run("admin", ctx => resendInvitation(ctx, { invitationId: accepted.id }))).rejects.toThrow(/no longer pending/);
    await invite();
    const [workspace] = await run("admin", ctx => listInvitations(ctx));
    await run("admin", ctx => manageGuest(ctx, { operation: "remove", userId: ids.other }));
    await expect(run("admin", ctx => resendInvitation(ctx, { invitationId: workspace!.id }))).rejects.toThrow(/no longer pending/);
    expect(await run("admin", ctx => listInvitations(ctx, "all"))).toEqual([]);
  });

  it("lets an assignment finish while guest removal waits for the board lock", async () => {
    await join(await invite(board));
    const taskId = (await add("Concurrent assignment"))[0]!.id;
    let removal: Promise<void> | undefined;
    try {
      await raw("admin", wsA, async c => {
        await c.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [board]);
        removal = run("admin", ctx => manageGuest(ctx, { operation: "remove", userId: ids.other }));
        // Wait for removal to hold the user row and request this transaction's board lock.
        await expect.poll(async () => (await c.query(
          "select 1 from pg_locks where not granted and locktype='advisory' and pg_backend_pid() = any(pg_blocking_pids(pid))",
        )).rowCount).toBe(1);
        await c.query("insert into task_assignees (workspace_id,task_id,user_id) values ($1,$2,$3)", [wsA, taskId, ids.other]);
      });
    } finally {
      await removal;
    }
    expect((await cards())[0]!.assigneeIds).toEqual([]);
    expect(await run("admin", listWorkspaceGuests)).toEqual([]);
  });

  it("converts a multi-board guest once, preserving restricted access and assignments", async () => {
    await join(await invite(board));
    await expect(raw("member", wsA, c => c.query("select app.manage_guest($1, 'convert', null)", [ids.other])))
      .rejects.toMatchObject(DENIED);
    const foreign = (await run("other", listBoards))[0]!;
    await expect(run("admin", ctx => manageGuest(ctx, { operation: "add", userId: ids.other, boardId: foreign.id })))
      .rejects.toThrow(/access has changed/);
    const pending = await invite();
    const taskId = (await add("Keep me"))[0]!.id;
    await run("admin", async ctx => {
      await assign(ctx, { taskId, userId: ids.other, assigned: true });
      await setVisibility(ctx, { boardId: board, visibility: "restricted" });
      await createBoard(ctx, { name: "Second", key: "TWO" });
    });
    const second = (await run("admin", ctx => findBoard(ctx, "TWO")))!.id;
    const token = await invite(second);
    expect(await run("admin", ctx => listInvitations(ctx, "all"))).toContainEqual(expect.objectContaining({ boardName: "Second" }));
    await run("admin", ctx => manageGuest(ctx, { operation: "add", userId: ids.other, boardId: second }));
    expect(await join(token)).toBeNull();
    expect(await run("admin", listWorkspaceGuests)).toMatchObject([{ email, boardIds: expect.arrayContaining([board, second]) }]);
    const convert = (ctx: WorkspaceContext) => manageGuest(ctx, { operation: "convert", userId: ids.other });
    await expect(run("member", convert)).rejects.toThrow(/workspace admins/);
    await expect(guest(listWorkspaceGuests)).rejects.toThrow(/workspace admins/);
    const results = await Promise.allSettled([run("admin", convert), run("admin", convert)]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(await join(pending)).toBeNull();
    expect(await run("admin", listWorkspaceGuests)).toEqual([]);
    expect(await guest(async ctx => ctx.role)).toBe("member");
    expect(await guest(listBoards)).toHaveLength(2);
    expect((await cards())[0]!.assigneeIds).toContain(ids.other);
  });

  it("removes a guest and pending invitations only in this workspace", async () => {
    const remove = (ctx: WorkspaceContext) => manageGuest(ctx, { operation: "remove", userId: ids.other });
    await expect(run("admin", remove)).rejects.toThrow(/access has changed/);
    await join(await invite(board));
    const pending = await invite();
    await run("admin", remove);
    expect(await join(pending)).toBeNull();
    await expect(guest(listBoards)).rejects.toThrow(/Workspace not found/);
    expect((await owner.query("select 1 from memberships where user_id=$1", [ids.other])).rowCount).toBeGreaterThan(0);
  });

  it("rejects expired, revoked and deleted board invitations", async () => {
    const expired = await invite(board);
    await owner.query("update invitations set expires_at=now() where board_id=$1", [board]);
    expect(await join(expired)).toBeNull();
    const revoked = await invite(board);
    await run("admin", async (ctx) => {
      expect(await listInvitations(ctx)).toEqual([]);
      const [pending] = await listInvitations(ctx, { boardId: board });
      await revokeInvitation(ctx, { invitationId: pending!.id });
    });
    expect(await join(revoked)).toBeNull();
    const deleted = await invite(board);
    await owner.query("delete from boards where id=$1", [board]);
    expect(await join(deleted)).toBeNull();
  });

  it("grants only the invited board and restricts guest assignments and contacts", async () => {
    await run("admin", (ctx) => createBoard(ctx, { name: "Internal", key: "INT" }));
    await run("admin", (ctx) => setBoardMember(ctx, { boardId: board, userId: ids.member, role: "admin" }));
    await expect(run("member", (ctx) => inviteMember(ctx, { boardId: board, email, role: "member" }))).rejects.toThrow(/workspace admins/);
    const replaced = await invite(board);
    const token = await invite(board);
    expect(await join(replaced)).toBeNull();
    expect(await tenant.withUser(ids.viewer, (db) => acceptInvitation(db, token))).toBeNull();
    expect(await join(token)).toBe("alpha/b/WEB");
    expect(await join(token)).toBeNull();
    await guest(async (ctx) => {
      expect(ctx.role).toBe("guest");
      expect(await listBoards(ctx)).toMatchObject([{ id: board }]);
      expect(await listMembers(ctx)).toEqual([]);
      expect(await listPeople(ctx, board)).toEqual([{ id: ids.member, name: "member" }, { id: ids.other, name: "other" }]);
      await createTask(ctx, { title: "Client task", columnId: cols[0]! });
    });
    await raw("other", wsA, async (db) => {
      expect((await db.query("select email from users")).rows).toEqual([{ email }]);
      expect((await db.query("select * from memberships where workspace_id=$1", [wsA])).rowCount).toBe(0);
      expect((await db.query("delete from board_guests")).rowCount).toBe(0);
      expect((await db.query("select key from boards")).rows).toEqual([{ key: "WEB" }]);
    });
    const taskId = (await cards())[0]!.id;
    await expect(guest((ctx) => assign(ctx, { taskId, userId: ids.viewer, assigned: true }))).rejects.toThrow(/cannot access/);
    await run("admin", (ctx) => assign(ctx, { taskId, userId: ids.viewer, assigned: true }));
    expect(await guest((ctx) => listPeople(ctx, board))).toContainEqual({ id: ids.viewer, name: "viewer" });
    await run("admin", (ctx) => assign(ctx, { taskId, userId: ids.other, assigned: true }));
    await run("admin", (ctx) => setVisibility(ctx, { boardId: board, visibility: "restricted" }));
    expect(await guest((ctx) => listCards(ctx, board))).toHaveLength(1);
    await run("admin", (ctx) => removeGuest(ctx, { boardId: board, userId: ids.other }));
    await expect(guest(listBoards)).rejects.toThrow(/Workspace not found/);
    expect((await cards())[0]!.assigneeIds).toEqual([]);
    expect((await owner.query("select * from notifications where recipient_id=$1", [ids.other])).rowCount).toBe(0);
  });

  it("limits files, labels, mentions and memory to allowed content", async () => {
    await join(await invite(board));
    const taskId = (await add("Review"))[0]!.id;
    await run("admin", async (ctx) => {
      await createLabel(ctx, { name: "Internal", color: "kelp" });
      await createLabel(ctx, { name: "Visible", color: "kelp" });
      const labelId = (await listLabels(ctx)).find((l) => l.name === "Visible")!.id;
      await setLabel(ctx, { taskId, labelId, on: true });
      await addComment(ctx, { taskId, body: "Ready @other", mentions: [ids.other] });
      await appendBoardMemory(ctx, { boardId: board, entry: "Private" });
    });
    expect(await guest(listLabels)).toMatchObject([{ name: "Visible" }]);
    expect(await guest(listNotifications)).toMatchObject([{ kind: "mentioned", actor: "admin" }]);
    expect(await guest((ctx) => loadBoardMemory(ctx, board))).toEqual({ content: "", version: 0 });
    await expect(guest((ctx) => appendBoardMemory(ctx, { boardId: board, entry: "Private" }))).rejects.toThrow(/unavailable/);
    const file = await guest((ctx) => startUpload(ctx, { taskId, size: 5, name: "note.txt" }, 10));
    await finishUpload(guest, file.id, async () => 5);
    expect(await run("admin", (ctx) => listAttachments(ctx, taskId))).toMatchObject([{ id: file.id }]);
    await guest((ctx) => addComment(ctx, { taskId, body: "Thanks @viewer", mentions: [ids.viewer] }));
    expect(await run("viewer", listNotifications)).toEqual([]);
  });

  it("keeps separate invitations and converts remaining grants on joining the workspace", async () => {
    await run("admin", (ctx) => createBoard(ctx, { name: "Second", key: "TWO" }));
    const second = (await run("admin", (ctx) => findBoard(ctx, "TWO")))!.id;
    const workspaceToken = await invite();
    const firstToken = await invite(board);
    const secondToken = await invite(second);
    await join(firstToken);
    await join(secondToken);
    expect(await guest(listBoards)).toHaveLength(2);
    await run("admin", (ctx) => removeGuest(ctx, { boardId: board, userId: ids.other }));
    expect(await guest(listBoards)).toMatchObject([{ id: second }]);
    await run("admin", (ctx) => setVisibility(ctx, { boardId: second, visibility: "restricted" }));
    expect(await join(workspaceToken)).toBe("alpha");
    expect(await guest(listBoards)).toHaveLength(2);
    expect((await owner.query("select * from board_guests")).rowCount).toBe(0);
  });
});
