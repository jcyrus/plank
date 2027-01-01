import { claimPrompt, releasePrompt, savePrompt } from "@/services/task-prompts";
import { sql } from "drizzle-orm";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTenantDb, type WorkspaceContext } from "@/lib/db/context";
import { createWorkerDb } from "@/lib/db/worker";
import { setBoardMember, setVisibility } from "@/services/access";
import { createAssistantServer } from "@/services/assistant-tools";
import {
  allowAssistantWrites,
  allowAssistants,
  assistantsAllowed,
  connectAssistant,
  disconnectAssistant,
  listConnectable,
  listConnections,
  setUsedHere,
} from "@/services/assistants";
import { createLabel, deleteBoard } from "@/services/boards";
import { UserError } from "@/services/errors";
import { removeMember } from "@/services/members";
import { addComment, createTask } from "@/services/tasks";
import { createPool } from "./database";

const owner = createPool("owner");
const app = createPool("app", 10);
const auth = createPool("auth");
const workerPool = createPool("worker");
const tenant = createTenantDb(app);
const DENIED = { code: "42501" };
const CLAUDE = "https://claude.test/client";
const OTHER_APP = "other-app";

type Who = "admin" | "member" | "viewer" | "outsider";
let ids: Record<Who, string>;
let ws: { alpha: string; bravo: string };
let board: string;
let columns: string[];
const onCreated = vi.fn();

const run = <T>(who: Who, fn: (ctx: WorkspaceContext) => Promise<T>, slug = "alpha") => tenant.withWorkspace(ids[who], slug, fn);

interface Reply {
  error: boolean;
  text: string;
  data: Record<string, unknown>;
}
async function rpc(who: Who, method: string, params: object, { client = CLAUDE, canCreate = true, scopes = [] as string[] } = {}): Promise<Record<string, never>> {
  const handler = createMcpHandler(() =>
    createAssistantServer({ tenant, userId: ids[who], clientId: client, scopes: canCreate ? ["tasks:create", ...scopes] : scopes, appUrl: "https://plank.test", onNotify: onCreated }),
  );
  const response = await handler.fetch(
    new Request("https://plank.test/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
  );
  const body = await response.text();
  return JSON.parse(/^data: (\{.*)$/m.exec(body)?.[1] ?? body);
}
async function call(who: Who, name: string, args: object = {}, options?: { client?: string; canCreate?: boolean; scopes?: string[] }): Promise<Reply> {
  const { result, error } = (await rpc(who, "tools/call", { name, arguments: args }, options)) as unknown as {
    result?: { isError?: boolean; content: { text: string }[] };
    error?: { message: string };
  };
  const text = result?.content[0]?.text ?? error?.message ?? "";
  const failed = !result || Boolean(result.isError);
  return { error: failed, text, data: failed ? {} : (JSON.parse(text) as Record<string, unknown>) };
}
const create = (who: Who, args: object = {}) => call(who, "create_task", { workspace: "alpha", board: "WEB", title: "New", ...args });
const count = async (table: string) => (await owner.query(`select 1 from ${table}`)).rowCount;
const approve = (who: Who, client = CLAUDE) =>
  auth.query("insert into oauth_consents (client_id, user_id, scopes) values ($1, $2, '{tasks:read}')", [client, ids[who]]);
async function connect(who: Who, chosen: string[], client = CLAUDE, scopes = ["tasks:create"]): Promise<void> {
  await tenant.withUser(ids[who], (db) => connectAssistant(db, client, chosen, scopes));
  await approve(who, client);
}

beforeEach(async () => {
  onCreated.mockClear();
  await owner.query("truncate workspaces, users, oauth_clients cascade");
  const { rows } = await owner.query<{ id: string; email: string }>(
    `insert into users (email, email_verified, name) values
       ('admin@a.test', true, 'Ada'), ('member@a.test', true, 'Milo'), ('viewer@a.test', true, 'Vera'), ('outsider@b.test', true, '')
     returning id, email`,
  );
  ids = Object.fromEntries(rows.map(({ id, email }) => [email.split("@")[0], id])) as Record<Who, string>;
  const made = await owner.query<{ id: string }>(
    "insert into workspaces (slug, name, assistants_allowed) values ('alpha', 'Alpha', true), ('bravo', 'Bravo', true) returning id",
  );
  ws = { alpha: made.rows[0]!.id, bravo: made.rows[1]!.id };
  await owner.query(
    `insert into memberships (workspace_id, user_id, role) values
       ($1, $3, 'admin'), ($1, $4, 'member'), ($1, $5, 'viewer'), ($2, $4, 'member'), ($2, $6, 'admin')`,
    [ws.alpha, ws.bravo, ids.admin, ids.member, ids.viewer, ids.outsider],
  );
  const { rows: boards } = await owner.query<{ id: string }>(
    `insert into boards (workspace_id, key, name, position) values ($1, 'WEB', 'Website', 'a0'), ($2, 'OPS', 'Operations', 'a0') returning id`,
    [ws.alpha, ws.bravo],
  );
  board = boards[0]!.id;
  const cols = await owner.query<{ id: string }>(
    `insert into columns (workspace_id, board_id, name, position) values
       ($1, $2, 'To do', 'a0'), ($1, $2, 'Doing', 'a1'), ($3, $4, 'To do', 'a0') returning id`,
    [ws.alpha, board, ws.bravo, boards[1]!.id],
  );
  columns = cols.rows.map(({ id }) => id);
  await auth.query(
    "insert into oauth_clients (client_id, name, redirect_uris) values ($1, 'Claude', '{https://claude.test/back}'), ($2, 'Other', '{http://localhost:1/cb}')",
    [CLAUDE, OTHER_APP],
  );
});
afterAll(() => Promise.all([owner, app, auth, workerPool].map((pool) => pool.end())));

describe("which workspaces an assistant can use", () => {
  it("is only those chosen, for that person and that assistant", async () => {
    await connect("member", [ws.alpha]);
    expect((await call("member", "list_workspaces")).data).toEqual({ workspaces: [{ slug: "alpha", name: "Alpha", role: "member" }] });
    expect((await call("member", "list_boards", { workspace: "alpha" })).data).toEqual({ boards: [{ key: "WEB", name: "Website" }] });

    // A member of Bravo, but did not choose it. The answer is the same as for a workspace that does not exist.
    const refused = await call("member", "list_boards", { workspace: "bravo" });
    expect(refused).toMatchObject({ error: true, text: expect.stringContaining("cannot use that workspace") });
    expect(await call("member", "list_boards", { workspace: "nowhere" })).toEqual(refused);
    expect(await call("member", "list_boards", { workspace: "alpha" }, { client: OTHER_APP })).toEqual(refused);
    expect(await call("admin", "list_boards", { workspace: "alpha" })).toEqual(refused);
  });

  it("never includes one the person is not in, or that does not allow assistants", async () => {
    await owner.query("update workspaces set assistants_allowed = false where slug = 'alpha'");
    const offered = await tenant.withUser(ids.member, (db) => listConnectable(db, ids.member, CLAUDE));
    expect(offered.map(({ name, allowed, chosen }) => [name, allowed, chosen])).toEqual([["Alpha", false, false], ["Bravo", true, false]]);
    // Refused as a whole, so nobody approves less than they were shown.
    await expect(connect("member", [ws.alpha, ws.bravo])).rejects.toThrow(UserError);
    await expect(connect("viewer", [ws.bravo])).rejects.toThrow(UserError);
    expect(await count("assistant_grants")).toBe(0);
  });

  it("is replaced by choosing again", async () => {
    await connect("member", [ws.alpha]);
    await tenant.withUser(ids.member, (db) => connectAssistant(db, CLAUDE, [ws.bravo], []));
    expect((await call("member", "list_boards", { workspace: "alpha" })).error).toBe(true);
    expect((await call("member", "list_boards", { workspace: "bravo" })).error).toBe(false);
  });

  it("ends when the person is removed, and does not return with them", async () => {
    await connect("member", [ws.alpha]);
    await run("admin", (ctx) => removeMember(ctx, { userId: ids.member }));
    expect((await call("member", "list_boards", { workspace: "alpha" })).error).toBe(true);
    await owner.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')", [ws.alpha, ids.member]);
    expect((await call("member", "list_boards", { workspace: "alpha" })).error).toBe(true);
  });

  it("ends when an admin turns assistants off, and does not return when they are turned on", async () => {
    await connect("member", [ws.alpha, ws.bravo]);
    await expect(run("member", (ctx) => allowAssistants(ctx, { on: false }))).rejects.toThrow(UserError);
    await run("admin", (ctx) => allowAssistants(ctx, { on: false }));
    expect(await run("viewer", assistantsAllowed)).toBe(false);
    expect((await call("member", "list_boards", { workspace: "alpha" })).error).toBe(true);
    expect((await call("member", "list_boards", { workspace: "bravo" })).error).toBe(false);
    await run("admin", (ctx) => allowAssistants(ctx, { on: true }));
    expect((await call("member", "list_boards", { workspace: "alpha" })).error).toBe(true);
  });
});

describe("managing connections", () => {
  it("lists a person's own, and adds or removes the workspace being viewed", async () => {
    await connect("member", [ws.alpha]);
    await connect("viewer", [ws.alpha], OTHER_APP);
    expect(await run("member", listConnections)).toEqual([
      { clientId: CLAUDE, name: "Claude", redirectUris: ["https://claude.test/back"], lastUsedAt: null, workspaces: ["Alpha"], here: true },
    ]);
    await run("member", (ctx) => setUsedHere(ctx, { clientId: CLAUDE, on: true }), "bravo");
    expect((await run("member", listConnections))[0]!.workspaces).toEqual(["Alpha", "Bravo"]);
    await run("member", (ctx) => setUsedHere(ctx, { clientId: CLAUDE, on: false }));
    expect((await call("member", "list_boards", { workspace: "alpha" })).error).toBe(true);
    expect((await call("member", "list_boards", { workspace: "bravo" })).error).toBe(false);
    expect((await run("member", listConnections))[0]).toMatchObject({ workspaces: ["Bravo"], here: false, lastUsedAt: expect.any(Date) });
  });

  it("does not add an assistant the person never approved, or where assistants are off", async () => {
    const add = (who: Who) => run(who, (ctx) => setUsedHere(ctx, { clientId: CLAUDE, on: true }));
    await expect(add("member")).rejects.toThrow(UserError);
    await approve("member");
    await expect(add("viewer")).rejects.toThrow(UserError);
    await owner.query("update workspaces set assistants_allowed = false");
    await expect(add("member")).rejects.toThrow(UserError);
    expect(await count("assistant_grants")).toBe(0);
  });

  it("disconnects at once, everywhere, for that person only", async () => {
    await owner.query("insert into memberships (workspace_id, user_id, role) values ($1, $2, 'viewer')", [ws.bravo, ids.viewer]);
    for (const who of ["member", "viewer"] as const) {
      await connect(who, [ws.alpha, ws.bravo]);
      await auth.query(
        "insert into oauth_refresh_tokens (token, client_id, user_id, expires_at, scopes) values ($1, $2, $3, now() + interval '1 day', '{}')",
        [who, CLAUDE, ids[who]],
      );
    }
    await run("member", (ctx) => disconnectAssistant(ctx, { clientId: CLAUDE }));
    for (const workspace of ["alpha", "bravo"]) expect((await call("member", "list_boards", { workspace })).error).toBe(true);
    expect((await call("member", "list_workspaces")).data).toEqual({ workspaces: [] });
    expect(await run("member", listConnections)).toEqual([]);
    expect((await owner.query("select token from oauth_refresh_tokens")).rows).toEqual([{ token: "viewer" }]);
    expect((await call("viewer", "list_boards", { workspace: "alpha" })).error).toBe(false);
  });
});

describe("what an assistant can read", () => {
  beforeEach(async () => {
    for (const who of ["admin", "member", "viewer"] as const) await connect(who, [ws.alpha]);
  });

  it("follows the person's board access", async () => {
    await run("member", (ctx) => createTask(ctx, { columnId: columns[0]!, title: "Secret plan" }));
    await run("admin", (ctx) => setVisibility(ctx, { boardId: board, visibility: "restricted" }));
    expect((await call("member", "list_boards", { workspace: "alpha" })).data).toEqual({ boards: [] });
    expect((await call("member", "get_board", { workspace: "alpha", board: "WEB" })).text).toContain("no board WEB");
    expect((await call("member", "get_task", { workspace: "alpha", key: "WEB-1" })).error).toBe(true);
    expect((await call("member", "search_tasks", { workspace: "alpha", query: "secret" })).data).toEqual({ tasks: [] });
    expect((await create("member")).text).toContain("no board WEB");
    await run("admin", (ctx) => setBoardMember(ctx, { boardId: board, userId: ids.member, role: "viewer" }));
    expect((await call("member", "get_board", { workspace: "alpha", board: "web" })).data).toMatchObject({ role: "viewer" });
    expect(await create("member")).toMatchObject({ error: true });
    expect(await count("tasks")).toBe(1);
  });

  it("shows boards and tasks by name, and never an email address", async () => {
    // Neither has a name: one has yet to choose it, and the other was imported.
    await owner.query("update users set name = '' where id = $1", [ids.viewer]);
    await run("admin", (ctx) => createLabel(ctx, { name: "Bug", color: "kelp" }));
    expect((await create("member", { title: "Fix footer", labels: ["bug"], assignees: ["ada"], due_date: "2027-01-08", priority: "high" })).error).toBe(false);
    const [task] = (await owner.query<{ id: string }>("select id from tasks")).rows;
    await run("admin", (ctx) => addComment(ctx, { taskId: task!.id, body: "On it", mentions: [] }));
    await owner.query("insert into comments (workspace_id, task_id, author_name, body) values ($1, $2, 'old@import.test', 'Hi')", [ws.alpha, task!.id]);

    const shown = await call("viewer", "get_board", { workspace: "alpha", board: "WEB" });
    expect(shown.data).toMatchObject({
      key: "WEB",
      role: "viewer",
      columns: [{ name: "To do" }, { name: "Doing" }],
      tasks: [{ key: "WEB-1", title: "Fix footer", column: "To do", priority: "high", due_date: "2027-01-08", labels: ["Bug"], assignees: ["Ada"] }],
      tasks_not_shown: 0,
    });
    const detail = await call("viewer", "get_task", { workspace: "alpha", key: "web-1" });
    expect(detail.data).toMatchObject({ url: "https://plank.test/w/alpha/b/WEB?task=WEB-1", comments: expect.arrayContaining([expect.objectContaining({ author: "Ada" })]) });
    const found = await call("viewer", "search_tasks", { workspace: "alpha", query: "footer" });
    for (const { text } of [shown, detail, found]) expect(text).not.toContain("@");
    expect(shown.text).toContain("Unnamed person");
  });
});

describe("creating tasks", () => {
  beforeEach(async () => {
    for (const who of ["admin", "member", "viewer"] as const) await connect(who, [ws.alpha]);
  });

  it("saves the details as the person, and notifies who it is assigned to", async () => {
    const made = await create("member", { title: " Ship it ", column: "doing", description: "**Now**", assignees: ["Ada", ids.member] });
    expect(made.data).toEqual({ created: "WEB-1", title: "Ship it", url: "https://plank.test/w/alpha/b/WEB?task=WEB-1" });
    expect((await owner.query("select title, description, column_id, created_by from tasks")).rows).toEqual([
      { title: "Ship it", description: "**Now**", column_id: columns[1], created_by: ids.member },
    ]);
    expect((await owner.query("select recipient_id from notifications")).rows).toEqual([{ recipient_id: ids.admin }]);
    expect((await owner.query("select user_id, source, label, requests, cards, input_tokens::int as tokens from ai_usage")).rows).toEqual([
      { user_id: ids.member, source: "assistant", label: "Claude", requests: 1, cards: 1, tokens: 0 },
    ]);
    expect(onCreated).toHaveBeenCalledOnce();
  });

  it("creates nothing, and says why, when something is wrong", async () => {
    await run("admin", (ctx) => createLabel(ctx, { name: "Bug", color: "kelp" }));
    await owner.query("update users set name = 'Ada' where id = $1", [ids.viewer]);
    for (const [args, reason] of [
      [{ labels: ["Bug", "Nope"] }, 'no label called "Nope" on this board. Choose from: Bug.'],
      [{ column: "Later" }, "Choose from: To do, Doing."],
      [{ column: columns[2] }, "no column"],
      [{ assignees: ["Ada"] }, "More than one person"],
      [{ assignees: [ids.outsider] }, "no person"],
      [{ due_date: "Friday" }, "valid date"],
      [{ title: "  " }, "Enter a title"],
      [{ assignees: Array(11).fill("Milo") }, ""],
      [{ board: "OPS" }, "no board OPS"],
    ] as const) {
      const refused = await create("member", args);
      expect(refused.error, JSON.stringify(args)).toBe(true);
      expect(refused.text).toContain(reason);
    }
    expect(await count("tasks")).toBe(0);
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("is refused to viewers, and not offered without permission to create", async () => {
    expect((await create("viewer")).text).toContain("Viewers can read tasks but not change them.");
    const offered = async (canCreate: boolean) =>
      ((await rpc("member", "tools/list", {}, { canCreate })) as unknown as { result: { tools: { name: string }[] } }).result.tools.map(({ name }) => name);
    const reading = ["list_workspaces", "list_boards", "get_board", "search_tasks", "get_task", "get_task_context", "get_board_memory", "get_task_prompt"];
    expect(await offered(true)).toEqual([...reading, "create_task"]);
    expect(await offered(false)).toEqual(reading);
    expect((await call("member", "create_task", { workspace: "alpha", board: "WEB", title: "x" }, { canCreate: false })).error).toBe(true);
    expect(await count("tasks")).toBe(0);
  });

  it("is limited to 20 a minute, counting those that fail, even at the same moment", async () => {
    for (let i = 0; i < 5; i++) await create("member", { column: "Nope" });
    const results = await Promise.all(Array.from({ length: 20 }, () => create("member")));
    expect(results.filter(({ error }) => !error)).toHaveLength(15);
    expect(results.find(({ error }) => error)!.text).toContain("Too many requests");
    expect(await count("tasks")).toBe(15);
    // Reading still works, others are not affected, and a minute later so does creating.
    expect((await call("member", "list_boards", { workspace: "alpha" })).error).toBe(false);
    expect((await create("admin")).error).toBe(false);
    await owner.query("update assistant_grants set window_start = now() - interval '61 seconds'");
    expect((await create("member")).error).toBe(false);
  });

  it("limits reading to 60 a minute", async () => {
    await owner.query("update assistant_grants set calls = 59");
    expect((await call("member", "list_boards", { workspace: "alpha" })).error).toBe(false);
    expect((await call("member", "list_boards", { workspace: "alpha" })).text).toContain("Too many requests");
  });

  it("hides unexpected errors", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await owner.query("alter table tasks add constraint broken check (title <> 'Boom')");
    try {
      const failed = await create("member", { title: "Boom" });
      expect(failed.text).toBe("Something went wrong in Plank and nothing was saved. Try again.");
      expect(log).toHaveBeenCalled();
    } finally {
      await owner.query("alter table tasks drop constraint broken");
      log.mockRestore();
    }
  });
});

describe("the database itself", () => {
  const raw = async (who: Who, workspace: string, statement: string, values: unknown[] = []) => {
    const client = await app.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.user_id', $1, true), set_config('app.workspace_id', $2, true)", [ids[who], workspace]);
      return await client.query(statement, values);
    } finally {
      await client.query("rollback");
      client.release();
    }
  };

  it("keeps connections private, and lets nobody grant access directly", async () => {
    await connect("member", [ws.alpha]);
    expect((await raw("admin", ws.alpha, "select * from assistant_grants")).rows).toEqual([]);
    expect((await raw("admin", ws.alpha, "delete from assistant_grants")).rowCount).toBe(0);
    // Their own, but in another workspace than the active one.
    expect((await raw("member", ws.bravo, "delete from assistant_grants")).rowCount).toBe(0);
    await expect(
      raw("member", ws.alpha, "insert into assistant_grants (workspace_id, user_id, client_id) values ($1, $2, $3)", [ws.alpha, ids.member, OTHER_APP]),
    ).rejects.toMatchObject(DENIED);
    await expect(raw("member", ws.alpha, "update assistant_grants set calls = 0")).rejects.toMatchObject(DENIED);
    expect((await raw("member", ws.alpha, "update workspaces set assistants_allowed = false")).rowCount).toBe(0);
    for (const table of ["jwks", "oauth_clients", "oauth_consents", "oauth_refresh_tokens", "oauth_access_tokens"]) {
      await expect(raw("admin", ws.alpha, `select * from ${table}`), table).rejects.toMatchObject(DENIED);
    }
    await expect(raw("admin", ws.alpha, "select app.expire_assistants()")).rejects.toMatchObject(DENIED);
  });

  it("forgets assistants nobody approved within a day", async () => {
    // Approved, then disconnected: it remembers its ID, so it must be able to come back.
    await connect("member", [ws.alpha]);
    await run("member", (ctx) => disconnectAssistant(ctx, { clientId: CLAUDE }));
    await auth.query("insert into oauth_clients (client_id, redirect_uris) values ('new', '{}')");
    await owner.query("update oauth_clients set created_at = now() - interval '2 days', updated_at = now() - interval '2 days' where client_id <> 'new'");
    await createWorkerDb(workerPool).expireAssistants();
    expect((await owner.query("select client_id from oauth_clients order by 1")).rows).toEqual([{ client_id: CLAUDE }, { client_id: "new" }]);
  });

  it("removes connections with their workspace, and tasks outlive a disconnected assistant", async () => {
    await connect("member", [ws.alpha, ws.bravo]);
    await create("member");
    await run("member", (ctx) => disconnectAssistant(ctx, { clientId: CLAUDE }));
    expect(await count("tasks")).toBe(1);
    await connect("member", [ws.bravo], OTHER_APP);
    await owner.query("delete from workspaces where slug = 'bravo'");
    expect(await count("assistant_grants")).toBe(0);
    await run("admin", (ctx) => deleteBoard(ctx, { boardId: board, confirmation: "WEB" }));
  });
});

describe("developer workflow", () => {
  const options = { scopes: ["tasks:edit", "tasks:comment", "memory:write"], canCreate: false };
  const target = { workspace: "alpha", key: "WEB-1" };
  const project = { workspace: "alpha", board: "WEB" };
  const write = (name: string, fields: object) => call("member", name, { ...target, ...fields }, options);
  beforeEach(async () => {
    await connect("member", [ws.alpha], CLAUDE, ["tasks:create", ...options.scopes]);
    await run("admin", (ctx) => allowAssistantWrites(ctx, { on: true }));
    await create("member", { description: "x".repeat(20001) + " needle" });
  });

  it("admits one generator, preserves a previous prompt on failure and refuses viewer writes", async () => {
    const id: string = (await owner.query("select id from tasks where board_id = $1", [board])).rows[0].id;
    await run("member", ctx => savePrompt(ctx, id, 0, { source: "mcp", content: "Original" }));
    const attempts = await Promise.allSettled(["member", "admin"].map(who =>
      run(who as Who, ctx => claimPrompt(ctx, id, 1))));
    expect(attempts.filter(a => a.status === "fulfilled")).toHaveLength(1);
    const winner = attempts.find(a => a.status === "fulfilled")!;
    await run("admin", ctx => releasePrompt(ctx, id, winner.value.lease));
    expect((await write("get_task_prompt", {})).data.content).toBe("Original");
    await expect(run("viewer", ctx => claimPrompt(ctx, id, 1))).rejects.toThrow();
    expect((await run("viewer", async ctx => ctx.db.execute(sql`update task_agent_prompts set content = 'bad'`))).rowCount).toBe(0);
    await run("member", ctx => savePrompt(ctx, id, 1, { source: "manual", content: null }));
    expect((await write("get_task_prompt", {})).data).toMatchObject({ available: false, version: 2 });
  });

  it("shares one revisioned prompt without sending its body in normal context", async () => {
    const { title, description_version } = (await write("get_task_context", {})).data;
    const fields = { title, description_version, version: 0, content: "Implement the requested fix." };
    expect((await write("save_task_prompt", fields)).data.version).toBe(1);
    expect((await write("save_task_prompt", fields)).error).toBe(true);
    expect((await write("get_task_context", {})).data.agent_prompt).toEqual({
      available: true, version: 1, stale: false, source: "mcp",
    });
    expect((await write("update_task", { title: "Changed" })).error).toBe(false);
    expect((await write("get_task_prompt", {})).data).toMatchObject({ stale: true, content: fields.content });
    expect((await write("save_task_prompt", { ...fields, version: 1 })).error).toBe(true);
    expect((await run("member", async ctx => ctx.db.execute(sql`select * from task_agent_prompts`), "bravo")).rowCount).toBe(0);
  });

  it("intersects live workspace permissions with the token after adding a workspace or narrowing consent", async () => {
    await run("outsider", (ctx) => allowAssistantWrites(ctx, { on: true }), "bravo");
    await run("member", (ctx) => createTask(ctx, { title: "Other", columnId: columns[2]! }), "bravo");
    await run("member", (ctx) => setUsedHere(ctx, { clientId: CLAUDE, on: true }), "bravo");
    const other = { workspace: "bravo", key: "OPS-1" };
    expect((await write("get_task_context", other)).data.permissions).toEqual({ edit: false, comment: false, append_memory: false });
    expect((await write("update_task", { ...other, title: "Wrong" })).text).toContain("Reconnect");
    expect((await create("member", { workspace: "bravo", board: "OPS" })).text).toContain("Reconnect");
    expect((await write("update_task", { title: "Allowed" })).error).toBe(false);
    await tenant.withUser(ids.member, (db) => connectAssistant(db, CLAUDE, [ws.alpha], ["tasks:comment"]));
    expect((await write("update_task", { title: "Wrong" })).text).toContain("Reconnect");
    expect((await write("move_task", { column: "Doing" })).text).toContain("Reconnect");
    expect((await call("member", "append_board_memory", { ...project, entry: "No" }, options)).text).toContain("Reconnect");
    expect((await write("add_comment", { body: "Allowed" })).error).toBe(false);
    expect((await write("get_task", {})).data.title).toBe("Allowed");
  });

  it("withholds versions for abbreviated descriptions and rejects pasted previews", async () => {
    const preview = (await write("get_task", {})).data;
    expect(preview).not.toHaveProperty("description_version");
    expect((await write("update_task", { priority: "low" })).data).not.toHaveProperty("description_version");
    expect((await write("update_task", { description: preview.description, description_version: 1 })).error).toBe(true);
    const full = (await write("get_task", { full_description: true })).data;
    expect(full.description).toContain("needle");
    expect(full.description_version).toBe(1);
  });

  it("resolves board guests for mentions and assignments while masking email fallbacks", async () => {
    await owner.query("insert into board_guests (workspace_id, board_id, user_id) values ($1,$2,$3)", [ws.alpha, board, ids.outsider]);
    const context = await write("get_task_context", {});
    expect(context.text).toContain("Unnamed person");
    expect(context.text).not.toContain("outsider@");
    await owner.query("update users set name = 'Visitor' where id = $1", [ids.outsider]);
    expect((await write("update_task", { add_assignees: ["Visitor"] })).error).toBe(false);
    expect((await write("get_task", {})).data.assignees).toEqual(["Visitor"]);
    expect((await write("add_comment", { body: "@Visitor please check", mentions: ["Visitor"] })).error).toBe(false);
    expect((await owner.query("select 1 from notifications where recipient_id=$1 and kind='mentioned'", [ids.outsider])).rowCount).toBe(1);
    expect((await write("update_task", { remove_assignees: [ids.outsider] })).error).toBe(false);
    expect((await write("get_task", {})).data.assignees).toEqual([]);
  });

  it("reads full context, applies atomic edits, moves and pages discussion", async () => {
    expect((await call("member", "get_task", target)).data.description_truncated).toBe(true);
    expect((await call("member", "search_tasks", { ...project, query: "needle" })).data.tasks).toHaveLength(1);
    const detail = await write("get_task_context", {});
    expect(detail.data.description).toContain("needle");
    expect(detail.data).toMatchObject({ permissions: { edit: true }, board: { memory: { version: 0 } } });
    await run("admin", (ctx) => createLabel(ctx, { name: "Bug", color: "kelp" }));
    expect((await write("update_task", { title: "Fixed", description: "Done", description_version: 1,
      add_labels: ["Bug"], add_assignees: ["Ada"], priority: "high" })).error).toBe(false);
    expect((await write("update_task", { title: "Lost", description: "Oops", description_version: 1 })).error).toBe(true);
    expect((await write("update_task", { title: "Lost", add_labels: ["Missing"] })).error).toBe(true);
    expect((await write("move_task", { column: "Doing" })).error).toBe(false);
    for (const body of ["Earlier", "Latest"]) expect((await write("add_comment", { body })).error).toBe(false);
    expect((await write("get_task_context", { comment_limit: 1 })).data).toMatchObject({
      title: "Fixed", description: "Done", description_version: 2, priority: "high", labels: ["Bug"],
      assignees: ["Ada"], column: "Doing", comments: [{ author: "Milo", body: "Latest" }], next_comment_offset: 1,
    });
    expect((await write("get_task", { comment_offset: 1 })).data.comments).toMatchObject([{ body: "Earlier" }]);
  });

  it("isolates matching task keys and shares one write budget across tools", async () => {
    await owner.query("update boards set key = 'WEB' where workspace_id = $1", [ws.bravo]);
    await run("member", (ctx) => createTask(ctx, { title: "Other", columnId: columns[2]! }), "bravo");
    await tenant.withUser(ids.member, (db) => connectAssistant(db, CLAUDE, [ws.alpha, ws.bravo], ["tasks:create", ...options.scopes]));
    expect((await write("update_task", { title: "Alpha" })).error).toBe(false);
    expect((await write("get_task_context", { workspace: "bravo" })).data.title).toBe("Other");
    await owner.query("update assistant_grants set created = 19, window_start = now()");
    expect((await write("add_comment", { body: "Last write" })).error).toBe(false);
    expect((await call("member", "append_board_memory", { ...project, entry: "Over" }, options)).text).toContain("Too many");
    expect((await create("member")).text).toContain("Too many");
    expect((await write("get_task", {})).data.title).toBe("Alpha");
  });

  it("preserves memory and refuses overflow", async () => {
    const append = (entry: string) => call("member", "append_board_memory", { ...project, entry }, options);
    expect((await append("First")).data.version).toBe(1);
    expect((await append("Second")).data.version).toBe(2);
    expect((await call("member", "get_board_memory", project)).data.content).toBe("- First\n- Second");
    await owner.query("update board_memories set content = repeat('x',10000)");
    expect((await append("Extra")).text).toContain("full");
  });

  it("rejects missing scopes, viewers, archived cards, destructive operations and revoked access", async () => {
    await connect("viewer", [ws.alpha], CLAUDE, options.scopes);
    expect((await call("viewer", "add_comment", { ...target, body: "No" }, options)).error).toBe(true);
    expect((await call("member", "update_task", { ...target, title: "No" })).error).toBe(true);
    for (const name of ["delete_task", "archive_task", "delete_comment", "delete_board_memory"]) {
      expect((await write(name, {})).error).toBe(true);
    }
    await owner.query("update tasks set archived_at = now()");
    expect((await write("add_comment", { body: "No" })).text).toContain("Archived");
    await run("admin", (ctx) => allowAssistantWrites(ctx, { on: false }));
    expect((await write("update_task", { title: "No" })).text).toContain("enable assistant edits");
    await run("member", (ctx) => disconnectAssistant(ctx, { clientId: CLAUDE }));
    expect((await write("get_task_context", {})).error).toBe(true);
  });
});
