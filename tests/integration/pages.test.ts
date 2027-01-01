import type { PoolClient } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTenantDb, type WorkspaceContext } from "@/lib/db/context";
import { setVisibility } from "@/services/access";
import { createBoard, findBoard } from "@/services/boards";
import {
  archivePage,
  createPage,
  deletePage,
  listArchivedPages,
  listPages,
  loadPage,
  movePage,
  newPageInput,
  renamePage,
  restorePage,
  savePage,
  sharePage,
} from "@/services/pages";
import { searchPages } from "@/services/search";
import { createPool } from "./database";

const owner = createPool("owner");
const app = createPool("app", 10);
const tenant = createTenantDb(app);

type Who = "admin" | "member" | "viewer" | "guest" | "other";
let ids: Record<Who, string>;
let wsA: string;
let board: string;
let second: string;

const run = <T>(who: Who, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  tenant.withWorkspace(ids[who], who === "other" ? "bravo" : "alpha", fn);
const add = async (title: string, parentId: string | null = null, body = "", who: Who = "member") =>
  (await run(who, (ctx) => createPage(ctx, { boardId: board, parentId, title, body }))).id;
const list = (who: Who = "member") => run(who, (ctx) => listPages(ctx, board));
const titles = async (who: Who = "member") => (await list(who)).map(({ title }) => title);
const share = (pageId: string, shared = true) => run("member", (ctx) => sharePage(ctx, { pageId, shared }));

/** As if application code forgot every check. */
async function raw<T>(who: Who, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await app.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('app.user_id', $1, true), set_config('app.workspace_id', $2, true)", [ids[who], wsA]);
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
  wsA = await make("insert into workspaces (slug, name) values ('alpha', 'A') returning id");
  const wsB = await make("insert into workspaces (slug, name) values ('bravo', 'B') returning id");
  ids = {} as Record<Who, string>;
  for (const who of ["admin", "member", "viewer", "guest", "other"] as const) {
    ids[who] = await make("insert into users (name, email, email_verified) values ($1, $1 || '@x.test', true) returning id", who);
    if (who === "guest") continue;
    await owner.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)", [
      who === "other" ? wsB : wsA,
      ids[who],
      who === "other" ? "admin" : who,
    ]);
  }
  await run("admin", (ctx) => createBoard(ctx, { name: "Website", key: "WEB" }));
  await run("admin", (ctx) => createBoard(ctx, { name: "App", key: "APP" }));
  board = (await run("admin", (ctx) => findBoard(ctx, "WEB")))!.id;
  second = (await run("admin", (ctx) => findBoard(ctx, "APP")))!.id;
  await owner.query("insert into board_guests (workspace_id, board_id, user_id) values ($1, $2, $3)", [wsA, board, ids.guest]);
});
afterAll(async () => {
  await Promise.all([owner.end(), app.end()]);
});

describe("access", () => {
  it("keeps pages inside their workspace", async () => {
    const id = await add("Secret plan");
    expect(await run("other", (ctx) => listPages(ctx, board))).toEqual([]);
    expect(await run("other", (ctx) => loadPage(ctx, board, id))).toBeNull();
    expect(await run("other", (ctx) => searchPages(ctx, "secret"))).toEqual([]);
    await expect(run("other", (ctx) => createPage(ctx, { boardId: board, parentId: null, title: "x", body: "" }))).rejects.toThrow("no longer exists");
    await expect(run("other", (ctx) => renamePage(ctx, { pageId: id, title: "x" }))).rejects.toThrow("no longer exists");
  });

  it("follows a restricted board", async () => {
    const id = await add("Plan");
    await run("admin", (ctx) => setVisibility(ctx, { boardId: board, visibility: "restricted" }));
    expect(await titles("member")).toEqual([]);
    expect(await titles("admin")).toEqual(["Plan"]);
    expect(await run("member", (ctx) => loadPage(ctx, board, id))).toBeNull();
    expect(await run("member", (ctx) => searchPages(ctx, "plan"))).toEqual([]);
    await expect(run("member", (ctx) => renamePage(ctx, { pageId: id, title: "x" }))).rejects.toThrow("no longer exists");
  });

  it("lets viewers read but not change, even past the service", async () => {
    const id = await add("Plan", null, "text");
    expect(await run("viewer", (ctx) => loadPage(ctx, board, id))).toMatchObject({ title: "Plan", body: "text", updatedBy: "member" });
    await expect(run("viewer", (ctx) => renamePage(ctx, { pageId: id, title: "x" }))).rejects.toThrow("not change it");
    await expect(add("x", null, "", "viewer")).rejects.toThrow("Viewers can read pages");
    expect((await raw("viewer", (c) => c.query("update pages set title = 'x'"))).rowCount).toBe(0);
    expect((await raw("member", (c) => c.query("delete from pages"))).rowCount).toBe(0);
  });

  it("does not let a page change board, kind or author", async () => {
    await add("Plan");
    for (const change of [`board_id = '${second}'`, "kind = 'table'", `created_by = '${ids.admin}'`]) {
      await expect(raw("member", (c) => c.query(`update pages set ${change}`))).rejects.toMatchObject({ code: "42501" });
    }
  });
});

describe("guests", () => {
  it("read shared pages only, and learn nothing of the rest", async () => {
    const parent = await add("Internal pricing", null, "margin 40%");
    const child = await add("Welcome", parent, "hello");
    await add("Salaries", child);
    expect(await titles("guest")).toEqual([]);
    await share(child);
    // At the top, with no trace of the page above it.
    expect(await list("guest")).toEqual([{ id: child, parentId: null, title: "Welcome", kind: "doc", shared: true }]);
    expect(await run("guest", (ctx) => loadPage(ctx, board, child))).toMatchObject({ body: "hello", updatedBy: null, parentId: null });
    expect(await run("member", (ctx) => loadPage(ctx, board, child))).toMatchObject({ parentId: parent });
    expect(await run("guest", (ctx) => loadPage(ctx, board, parent))).toBeNull();
    expect(await run("guest", (ctx) => searchPages(ctx, "margin"))).toEqual([]);
    expect(await run("guest", (ctx) => searchPages(ctx, "hello"))).toHaveLength(1);
    expect((await raw("guest", (c) => c.query("select title from pages"))).rows).toEqual([{ title: "Welcome" }]);

    await run("member", (ctx) => archivePage(ctx, { pageId: child }));
    expect((await raw("guest", (c) => c.query("select title from pages"))).rows).toEqual([]);
  });

  it("cannot write, through the service or around it", async () => {
    const id = await add("Welcome");
    await share(id);
    await expect(run("guest", (ctx) => renamePage(ctx, { pageId: id, title: "x" }))).rejects.toThrow("not change it");
    await expect(run("guest", (ctx) => sharePage(ctx, { pageId: id, shared: false }))).rejects.toThrow("not change it");
    await expect(add("x", null, "", "guest")).rejects.toThrow("no longer exists");
    expect((await raw("guest", (c) => c.query("update pages set title = 'x'"))).rowCount).toBe(0);
    expect((await raw("guest", (c) => c.query("delete from pages"))).rowCount).toBe(0);
    await expect(
      raw("guest", (c) =>
        c.query("insert into pages (workspace_id, board_id, title, position, shared_with_guests, created_by, updated_by) values ($1, $2, 'x', 'a5', true, $3, $3)", [wsA, board, ids.guest]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

describe("nesting", () => {
  const move = (pageId: string, parentId: string | null, aboveId: string | null = null, belowId: string | null = null) =>
    run("member", (ctx) => movePage(ctx, { pageId, parentId, aboveId, belowId }));

  it("keeps order, and refuses loops", async () => {
    const [a, b, c] = [await add("A"), await add("B"), await add("C")];
    await move(c, null, null, a);
    expect(await titles()).toEqual(["C", "A", "B"]);
    await move(b, a);
    expect((await list()).find(({ id }) => id === b)?.parentId).toBe(a);
    await expect(move(a, b)).rejects.toThrow("inside itself");
    await expect(move(a, a)).rejects.toThrow("inside itself");
  });

  it("refuses two moves that would make a loop together", async () => {
    const [a, b] = [await add("A"), await add("B")];
    const results = await Promise.allSettled([move(a, b), move(b, a)]);
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("stops at five levels, counting what moves along", async () => {
    let parent: string | null = null;
    const chain: string[] = [];
    for (const title of ["1", "2", "3", "4", "5"]) chain.push((parent = await add(title, parent)));
    await expect(add("6", parent)).rejects.toThrow("5 levels");
    const top = await add("Top");
    await add("Under", top);
    await expect(move(top, chain[3]!)).rejects.toThrow("5 levels");
    await move(top, chain[2]!);
  });

  it("keeps a page and its parent on one board", async () => {
    const elsewhere = (await run("member", (ctx) => createPage(ctx, { boardId: second, parentId: null, title: "Other", body: "" }))).id;
    await expect(add("x", elsewhere)).rejects.toThrow("no longer exists");
    const id = await add("Here");
    await expect(raw("member", (c) => c.query("update pages set parent_id = $1 where id = $2", [elsewhere, id]))).rejects.toMatchObject({ code: "23503" });
  });
});

describe("editing", () => {
  it("refuses a stale save, and a rename counts as a change", async () => {
    const pageId = await add("Plan");
    const save = (version: number, body: string) => run("member", (ctx) => savePage(ctx, { pageId, title: "Plan", body, version }));
    expect(await save(1, "first")).toBe(true);
    expect(await save(1, "second")).toBe(false);
    await run("admin", (ctx) => renamePage(ctx, { pageId, title: "Renamed" }));
    expect(await save(2, "third")).toBe(false);
    expect(await run("member", (ctx) => loadPage(ctx, board, pageId))).toMatchObject({ title: "Renamed", body: "first", version: 3, updatedBy: "admin" });
  });

  it("does not report success if access ended while waiting for a turn", async () => {
    const pageId = await add("Plan", null, "old");
    const c = await owner.connect();
    try {
      await c.query("begin");
      await c.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [board]);
      await c.query("update memberships set role = 'viewer' where user_id = $1", [ids.member]);
      const saving = run("member", (ctx) => savePage(ctx, { pageId, title: "Plan", body: "new", version: 1 }));
      const outcome = expect(saving).rejects.toThrow("no longer change this page");
      await expect.poll(async () => (await owner.query("select 1 from pg_locks where locktype = 'advisory' and not granted")).rowCount).toBe(1);
      await c.query("commit");
      await outcome;
    } finally {
      c.release();
    }
    expect(await run("member", (ctx) => loadPage(ctx, board, pageId))).toMatchObject({ body: "old", version: 1 });
  });

  it("checks the text", () => {
    const from = (input: object) => newPageInput.safeParse({ boardId: crypto.randomUUID(), parentId: null, title: "T", ...input });
    expect(from({ body: "a\r\nb" }).data?.body).toBe("a\nb");
    expect(from({ title: "  " }).success).toBe(false);
    expect(from({ body: "x".repeat(100_001) }).success).toBe(false);
  });
});

describe("the archive", () => {
  const archive = (pageId: string) => run("member", (ctx) => archivePage(ctx, { pageId }));
  const restore = (pageId: string) => run("member", (ctx) => restorePage(ctx, { pageId }));

  it("takes subpages along, and brings back only those", async () => {
    const top = await add("Top");
    const early = await add("Early", top);
    await add("Late", top);
    await archive(early);
    await archive(top);
    expect(await titles()).toEqual([]);
    expect((await run("viewer", (ctx) => listArchivedPages(ctx, board))).map(({ title }) => title)).toEqual(["Top", "Early"]);
    await expect(add("x", top)).rejects.toThrow("no longer exists");
    await expect(run("member", (ctx) => savePage(ctx, { pageId: top, title: "x", body: "", version: 1 }))).rejects.toThrow("archived");
    await restore(top);
    expect(await titles()).toEqual(["Top", "Late"]);
    await restore(early);
    expect((await list()).find(({ id }) => id === early)?.parentId).toBe(top);
  });

  it("restores to the top when the page above is still archived", async () => {
    const top = await add("Top");
    const child = await add("Child", top);
    await archive(child);
    await archive(top);
    await restore(child);
    expect(await list()).toMatchObject([{ id: child, parentId: null }]);
  });

  it("is the only way to deletion, for board admins", async () => {
    const pageId = await add("Top");
    await add("Child", pageId);
    await expect(run("admin", (ctx) => deletePage(ctx, { pageId }))).rejects.toThrow("Archive this page");
    await archive(pageId);
    await expect(run("member", (ctx) => deletePage(ctx, { pageId }))).rejects.toThrow("Only board admins");
    await run("admin", (ctx) => deletePage(ctx, { pageId }));
    expect((await owner.query("select 1 from pages")).rowCount).toBe(0);
  });
});

it("finds pages by title first, then text, on current pages only", async () => {
  await add("Notes", null, "the deploy steps and 100% coverage");
  await add("Deploy");
  const gone = await add("Deploy old");
  await run("member", (ctx) => archivePage(ctx, { pageId: gone }));
  const find = async (text: string) => (await run("viewer", (ctx) => searchPages(ctx, text))).map(({ title }) => title);
  expect(await find("deploy")).toEqual(["Deploy", "Notes"]);
  expect(await find("100% steps")).toEqual(["Notes"]);
  expect(await find("1_0")).toEqual([]);
  expect(await find(" ")).toEqual([]);
});
