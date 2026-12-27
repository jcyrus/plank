import type { PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { writeMarkdown } from "@/lib/rich-text";
import { createTenantDb, type WorkspaceContext } from "@/lib/db/context";
import { assertRestrictedRole } from "@/lib/db/role-check";
import { createWorkerDb, type NotificationEmail } from "@/lib/db/worker";
import { deliver } from "@/lib/outbox";
import { deleteObject, downloadUrl, storedSize, uploadUrl } from "@/lib/storage";
import {
  attachmentError,
  deleteAttachment,
  findAttachment,
  finishUpload,
  listAttachments,
  startUpload,
} from "@/services/attachments";
import { createBoard, deleteBoard, findBoard, listCards, listColumns } from "@/services/boards";
import { countUnread, listNotifications, markRead, wantEmail, wantsEmail } from "@/services/notifications";
import { searchTasks } from "@/services/search";
import {
  addComment,
  archiveTask,
  assign as assignPerson,
  createTask,
  deleteComment,
  deleteTask,
  editComment,
  editDescription,
  editTask,
} from "@/services/tasks";
import { editTasks } from "@/services/task-edits";
import { createPool, urls } from "./database";

const owner = createPool("owner");
const app = createPool("app", 10);
const workerPool = createPool("worker");
const worker = createWorkerDb(workerPool);
const tenant = createTenantDb(app);
const DENIED = { code: "42501" };
const LIMIT = 1024 * 1024;

type Who = "admin" | "member" | "viewer" | "other";
let ids: Record<Who, string>;
let ws: Record<"alpha" | "bravo", string>;
let task: string;
let foreignTask: string;

const slugOf = (who: Who) => (who === "other" ? "bravo" : "alpha");
const run = <T>(who: Who, fn: (ctx: WorkspaceContext) => Promise<T>) => tenant.withWorkspace(ids[who], slugOf(who), fn);

/** Raw plank_app transaction, as if application code forgot every check. */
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

async function addTask(who: Who, title: string): Promise<string> {
  return run(who, async (ctx) => {
    const board = (await findBoard(ctx, "WEB"))!;
    await createTask(ctx, { columnId: (await listColumns(ctx, board.id))[0]!.id, title });
    return (await listCards(ctx, board.id)).find((card) => card.title === title)!.id;
  });
}
const put = (url: string, body: string, type = "application/octet-stream") =>
  fetch(url, { method: "PUT", body, headers: { "Content-Type": type, "If-None-Match": "*" } });

async function attach(who: Who, taskId: string, name: string, body: string): Promise<{ id: string; key: string }> {
  const file = await run(who, (ctx) => startUpload(ctx, { taskId, name, size: body.length }, LIMIT));
  expect((await put(await uploadUrl(file.key, body.length), body)).status).toBe(200);
  await finishUpload((fn) => run(who, fn), file.id, storedSize);
  return file;
}

beforeAll(() => {
  const settings = {
    APP_URL: "http://localhost:3000",
    AUTH_SECRET: "integration-test-secret-integration-test",
    DATABASE_URL: urls.app,
    AUTH_DATABASE_URL: urls.auth,
    WORKER_DATABASE_URL: urls.worker,
    SMTP_URL: "smtp://localhost:1026",
    MAIL_FROM: "plank@localhost.test",
    S3_ENDPOINT: "http://localhost:54330",
    S3_BUCKET: "plank",
    S3_ACCESS_KEY_ID: "plank",
    S3_SECRET_ACCESS_KEY: "plank-local-storage",
  };
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await Promise.all([owner.end(), app.end(), workerPool.end()]);
});

beforeEach(async () => {
  await owner.query("truncate users, workspaces, storage_deletions cascade");
  const people = await owner.query<{ id: string; name: string }>(
    `insert into users (name, email, email_verified)
     select n, lower(n) || '@example.test', true from unnest(array['Ada','Mia','Vic','Otto']) n returning id, name`,
  );
  const id = (name: string) => people.rows.find((row) => row.name === name)!.id;
  ids = { admin: id("Ada"), member: id("Mia"), viewer: id("Vic"), other: id("Otto") };
  const spaces = await owner.query<{ id: string; slug: string }>(
    "insert into workspaces (slug, name) values ('alpha', 'Alpha'), ('bravo', 'Bravo') returning id, slug",
  );
  const space = (slug: string) => spaces.rows.find((row) => row.slug === slug)!.id;
  ws = { alpha: space("alpha"), bravo: space("bravo") };
  await owner.query(
    `insert into memberships (workspace_id, user_id, role)
     values ($1, $3, 'admin'), ($1, $4, 'member'), ($1, $5, 'viewer'), ($2, $6, 'admin')`,
    [ws.alpha, ws.bravo, ids.admin, ids.member, ids.viewer, ids.other],
  );
  for (const who of ["admin", "other"] as const) await run(who, (ctx) => createBoard(ctx, { name: "Website", key: "WEB" }));
  task = await addTask("member", "Fix header");
  foreignTask = await addTask("other", "Secret header");
});

describe("attachments", () => {
  it("stores a file, shows it once verified, and hands out working downloads", async () => {
    const file = await run("member", (ctx) => startUpload(ctx, { taskId: task, name: "Brief é.html", size: 5 }, LIMIT));
    expect(file.key).toBe(`${ws.alpha}/${file.id}`);
    // Others cannot see or download it until it is complete.
    expect(await run("admin", (ctx) => listAttachments(ctx, task))).toEqual([]);
    expect(await run("member", (ctx) => findAttachment(ctx, file.id))).toBeNull();
    await put(await uploadUrl(file.key, 5), "<b>x>");
    await finishUpload((fn) => run("member", fn), file.id, storedSize);

    expect(await run("viewer", (ctx) => listAttachments(ctx, task))).toMatchObject([{ name: "Brief é.html", size: 5 }]);
    const found = (await run("viewer", (ctx) => findAttachment(ctx, file.id)))!;
    const response = await fetch(await downloadUrl(found.key, found.name));
    expect(await response.text()).toBe("<b>x>");
    // Never rendered by the browser.
    expect(response.headers.get("content-type")).toBe("application/octet-stream");
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="Brief _.html"; filename*=UTF-8''Brief%20%C3%A9.html`,
    );
  });

  it("refuses uploads of any other size, type or place, and altered or expired links", async () => {
    const { key } = await run("member", (ctx) => startUpload(ctx, { taskId: task, name: "a", size: 5 }, LIMIT));
    const url = await uploadUrl(key, 5);
    expect((await put(url, "too long")).status).toBe(403);
    expect((await put(url, "12345", "text/html")).status).toBe(403);
    expect((await put(url.replace(key, `${ws.bravo}/x`), "12345")).status).toBe(403);
    expect((await fetch(url)).status).toBe(403);
    expect(await storedSize(key)).toBeNull();

    await attach("member", task, "b", "hello");
    vi.useFakeTimers({ now: Date.now() - 120_000, toFake: ["Date"] });
    const old = await downloadUrl(key, "a").finally(() => vi.useRealTimers());
    const expired = await fetch(old);
    expect(expired.status).toBe(403);
    expect(await expired.text()).toMatch(/expired/i);
  });

  it("never lets a checked file be replaced", async () => {
    const { key } = await run("member", (ctx) => startUpload(ctx, { taskId: task, name: "a", size: 5 }, LIMIT));
    const url = await uploadUrl(key, 5);
    expect((await put(url, "first")).status).toBe(200);
    expect((await put(url, "other")).status).toBe(412);
    const unconditional = { method: "PUT", body: "other", headers: { "Content-Type": "application/octet-stream" } };
    expect((await fetch(url, unconditional)).status).toBe(403);
    expect(await (await fetch(await downloadUrl(key, "a"))).text()).toBe("first");
  });

  it("limits unfinished uploads per person", async () => {
    const start = (who: Who) => run(who, (ctx) => startUpload(ctx, { taskId: task, name: "a", size: 5 }, LIMIT));
    for (let i = 0; i < 20; i++) await start("member");
    await expect(start("member")).rejects.toThrow("unfinished");
    await start("admin");
  });

  it("removes a file that did not arrive or arrived the wrong size", async () => {
    for (const actual of [null, 4]) {
      const { id } = await run("member", (ctx) => startUpload(ctx, { taskId: task, name: "a", size: 5 }, LIMIT));
      await expect(finishUpload((fn) => run("member", fn), id, async () => actual)).rejects.toThrow("did not arrive in full");
      expect((await owner.query("select 1 from attachments where id = $1", [id])).rowCount).toBe(0);
    }
  });

  it("shows on its card once uploaded, as do comments and a description", async () => {
    const taskId = await addTask("member", "Counted");
    const card = (who: Who) =>
      run(who, async (ctx) => (await listCards(ctx, (await findBoard(ctx, "WEB"))!.id)).find(({ id }) => id === taskId));
    expect(await card("member")).toMatchObject({ attachments: 0, comments: 0, hasDescription: false });
    await run("member", (ctx) => startUpload(ctx, { taskId, name: "unfinished.txt", size: 1 }, LIMIT));
    expect(await card("member")).toMatchObject({ attachments: 0 });
    await attach("member", taskId, "done.txt", "x");
    await run("member", (ctx) => addComment(ctx, { taskId, body: "Done", mentions: [] }));
    await owner.query("update tasks set description = 'Words' where id = $1", [taskId]);
    expect(await card("viewer")).toMatchObject({ attachments: 1, comments: 1, hasDescription: true });
  });

  it("enforces the size limit and hides attachments when storage is off", async () => {
    const start = (size: number, limit: number | null) =>
      run("member", (ctx) => startUpload(ctx, { taskId: task, name: "a", size }, limit));
    await expect(start(LIMIT + 1, LIMIT)).rejects.toThrow("up to 1 MB");
    await expect(start(1, null)).rejects.toThrow("not set up");
  });

  it("keeps every step inside the workspace", async () => {
    const mine = await attach("member", task, "a.txt", "hello");
    const theirs = await attach("other", foreignTask, "secret.txt", "secret");
    expect(await run("admin", (ctx) => findAttachment(ctx, theirs.id))).toBeNull();
    expect(await run("admin", (ctx) => listAttachments(ctx, foreignTask))).toEqual([]);
    await expect(run("admin", (ctx) => deleteAttachment(ctx, { attachmentId: theirs.id }))).rejects.toThrow("already gone");
    await expect(finishUpload((fn) => run("other", fn), mine.id, storedSize)).rejects.toThrow("no longer waiting");
    const refused: unknown = await run("member", (ctx) =>
      startUpload(ctx, { taskId: foreignTask, name: "a", size: 1 }, LIMIT),
    ).catch((error: unknown) => error);
    expect(attachmentError(refused)).toMatchObject({ message: expect.stringContaining("no longer exists") as string });

    const insert = "insert into attachments (workspace_id, task_id, uploaded_by, name, size) values ($1, $2, $3, 'x', 1)";
    await expect(raw("member", ws.alpha, (c) => c.query(insert, [ws.bravo, foreignTask, ids.member]))).rejects.toMatchObject(DENIED);
    await expect(raw("member", ws.bravo, (c) => c.query(insert, [ws.bravo, foreignTask, ids.member]))).rejects.toMatchObject(DENIED);
    expect((await raw("member", ws.bravo, (c) => c.query("select 1 from attachments"))).rowCount).toBe(0);
  });

  it("limits roles, and protects fields that must not change", async () => {
    const { id } = await attach("admin", task, "a.txt", "hello");
    await expect(run("viewer", (ctx) => startUpload(ctx, { taskId: task, name: "a", size: 1 }, LIMIT))).rejects.toThrow("Viewers");
    await expect(run("member", (ctx) => deleteAttachment(ctx, { attachmentId: id }))).rejects.toThrow("not yours");
    const insert = "insert into attachments (workspace_id, task_id, uploaded_by, name, size) values ($1, $2, $3, 'x', 1)";
    await expect(raw("viewer", ws.alpha, (c) => c.query(insert, [ws.alpha, task, ids.viewer]))).rejects.toMatchObject(DENIED);
    await expect(raw("member", ws.alpha, (c) => c.query(insert, [ws.alpha, task, ids.admin]))).rejects.toMatchObject(DENIED);
    for (const who of ["viewer", "member"] as const) {
      expect((await raw(who, ws.alpha, (c) => c.query("delete from attachments"))).rowCount).toBe(0);
      expect((await raw(who, ws.alpha, (c) => c.query("update attachments set ready_at = null"))).rowCount).toBe(0);
    }
    for (const field of ["name", "size", "task_id", "workspace_id", "uploaded_by", "created_at", "id"]) {
      await expect(raw("admin", ws.alpha, (c) => c.query(`update attachments set ${field} = ${field}`))).rejects.toMatchObject(DENIED);
    }
  });

  it("deletes stored files however their task went away", async () => {
    const files = [await attach("member", task, "1", "one"), await attach("member", task, "2", "two")];
    const second = await addTask("member", "Second");
    files.push(await attach("member", second, "3", "three"));
    await run("member", (ctx) => deleteAttachment(ctx, { attachmentId: files[0]!.id }));
    await run("admin", (ctx) => deleteTask(ctx, { taskId: task }));
    await run("admin", async (ctx) => deleteBoard(ctx, { boardId: (await findBoard(ctx, "WEB"))!.id, confirmation: "WEB" }));

    const sendEmail = async () => undefined;
    // Their upload links may still work, so nothing is deleted yet.
    expect((await deliver({ db: worker, sendEmail, deleteFile: deleteObject }, 5000)).files.done).toBe(0);
    const due = await owner.query<{ ok: boolean }>(
      "select bool_and(due_at between now() + interval '55 minutes' and now() + interval '1 hour') as ok from storage_deletions",
    );
    expect(due.rows).toEqual([{ ok: true }]);
    await owner.query("update storage_deletions set due_at = now()");
    // Storage is down: everything stays queued.
    const down = await deliver({ db: worker, sendEmail, deleteFile: () => Promise.reject(new Error("down")) }, 5000);
    expect(down.files).toEqual({ done: 0, failed: 3 });
    expect((await deliver({ db: worker, sendEmail, deleteFile: deleteObject }, 5000)).files.done).toBe(0);
    for (const { key } of files) expect(await storedSize(key)).toBeGreaterThan(0);

    await owner.query("update storage_deletions set due_at = now()");
    expect((await deliver({ db: worker, sendEmail, deleteFile: deleteObject }, 5000)).files).toEqual({ done: 3, failed: 0 });
    for (const { key } of files) expect(await storedSize(key)).toBeNull();
    expect((await owner.query("select 1 from storage_deletions")).rowCount).toBe(0);
  });

  it("clears abandoned uploads after a day, and waits out uploads cancelled midway", async () => {
    const start = () => run("member", (ctx) => startUpload(ctx, { taskId: task, name: "a", size: 5 }, LIMIT));
    const [stale, fresh, cancelled] = [await start(), await start(), await start()];
    await run("member", (ctx) => deleteAttachment(ctx, { attachmentId: cancelled.id }));
    await owner.query("update attachments set created_at = now() - interval '25 hours' where id = $1", [stale.id]);
    expect(await worker.expireUploads()).toBe(1);
    expect((await owner.query<{ id: string }>("select id from attachments")).rows).toEqual([{ id: fresh.id }]);
    expect((await worker.claimDeletions(10)).map((d) => d.object_key)).toEqual([stale.key]);
  });
});

describe("notifications", () => {
  const assign = (who: Who, userId: string, assigned = true) => run(who, (ctx) => assignPerson(ctx, { taskId: task, userId, assigned }));
  const inbox = (who: Who) => run(who, listNotifications);
  const comment = (who: Who, body: string, mentions: string[]) => run(who, (ctx) => addComment(ctx, { taskId: task, body, mentions }));

  it("tells the assignee once, and never about their own change", async () => {
    await assign("member", ids.member);
    expect(await inbox("member")).toEqual([]);
    await assign("member", ids.admin);
    await assign("member", ids.admin);
    await assign("member", ids.admin, false);
    await assign("member", ids.admin);
    await run("member", (ctx) => editTask(ctx, { taskId: task, priority: "high" }));
    expect(await inbox("admin")).toMatchObject([{ kind: "assigned", actor: "Mia", boardKey: "WEB", taskNumber: 1, read: false }]);
  });

  it("tells people picked and still named in the text, and only members", async () => {
    await comment("member", "@Ada and @Vic, look. Not Otto.", [ids.admin, ids.viewer, ids.other, ids.member]);
    await comment("member", "I removed the name", [ids.admin]);
    await comment("member", "@Adam is someone else", [ids.admin]);
    expect(await inbox("admin")).toHaveLength(1);
    expect(await inbox("viewer")).toMatchObject([{ kind: "mentioned", actor: "Mia" }]);
    expect(await inbox("member")).toEqual([]);
    expect((await owner.query("select 1 from notifications where recipient_id = $1", [ids.other])).rowCount).toBe(0);

    await run("member", (ctx) => editDescription(ctx, { taskId: task, description: "Ask @Ada", version: 1, mentions: [ids.admin] }));
    // A stale save tells no one.
    await run("member", (ctx) => editDescription(ctx, { taskId: task, description: "Ask @Ada", version: 1, mentions: [ids.admin] }));
    expect(await inbox("admin")).toHaveLength(2);
  });

  it("finds names that the description editor had to escape", async () => {
    await owner.query("update users set name = 'Ada_B & <Co>' where id = $1", [ids.admin]);
    try {
      const description = writeMarkdown({
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Ask @Ada_B & <Co> *now*" }] }],
      });
      expect(description).toContain("\\<Co>");
      await run("member", (ctx) => editDescription(ctx, { taskId: task, description, version: 1, mentions: [ids.admin] }));
      expect(await inbox("admin")).toHaveLength(1);
    } finally {
      await owner.query("update users set name = 'Ada' where id = $1", [ids.admin]);
    }
  });

  it("goes away with its comment, task or membership", async () => {
    await comment("member", "@Ada", [ids.admin]);
    const { rows } = await owner.query<{ id: string }>("select id from comments");
    const commentId = rows[0]!.id;
    await run("member", (ctx) => editComment(ctx, { commentId, body: "@Ada @Vic", mentions: [ids.viewer] }));
    expect(await inbox("viewer")).toHaveLength(1);
    await run("member", (ctx) => deleteComment(ctx, { commentId }));
    expect([...(await inbox("admin")), ...(await inbox("viewer"))]).toEqual([]);

    await assign("member", ids.viewer);
    await owner.query("delete from memberships where user_id = $1", [ids.viewer]);
    expect((await owner.query("select 1 from notifications")).rowCount).toBe(0);
  });

  it("is private to the recipient, even from admins", async () => {
    await assign("admin", ids.member);
    expect(await inbox("admin")).toEqual([]);
    expect(await run("member", (ctx) => countUnread(ctx, task))).toBe(1);
    expect((await raw("admin", ws.alpha, (c) => c.query("select id from notifications"))).rowCount).toBe(0);
    expect((await raw("admin", ws.alpha, (c) => c.query("update notifications set read_at = now()"))).rowCount).toBe(0);
    expect((await raw("member", ws.bravo, (c) => c.query("select id from notifications"))).rowCount).toBe(0);
    await run("admin", (ctx) => markRead(ctx, {}));
    expect(await run("member", (ctx) => countUnread(ctx))).toBe(1);
    await run("member", (ctx) => markRead(ctx, { taskId: task }));
    expect(await run("member", (ctx) => countUnread(ctx))).toBe(0);
  });

  it("cannot be forged, aimed at another workspace, or tampered with", async () => {
    const insert = (kind = "mentioned") =>
      `insert into notifications (workspace_id, recipient_id, actor_id, kind, task_id) values ($1, $2, $3, '${kind}', $4)`;
    const attempt = (who: Who, active: string, values: string[], kind?: string) =>
      raw(who, active, (c) => c.query(insert(kind), values));
    await expect(attempt("member", ws.alpha, [ws.alpha, ids.viewer, ids.admin, task])).rejects.toMatchObject(DENIED);
    await expect(attempt("member", ws.alpha, [ws.alpha, ids.admin, ids.member, task], "assigned")).rejects.toMatchObject(DENIED);
    await expect(attempt("viewer", ws.alpha, [ws.alpha, ids.admin, ids.viewer, task])).rejects.toMatchObject(DENIED);
    await expect(attempt("member", ws.bravo, [ws.bravo, ids.other, ids.member, foreignTask])).rejects.toMatchObject(DENIED);
    await expect(attempt("member", ws.alpha, [ws.alpha, ids.other, ids.member, task])).rejects.toMatchObject({
      constraint: "notifications_recipient_fk",
    });
    await expect(attempt("member", ws.alpha, [ws.alpha, ids.admin, ids.member, foreignTask])).rejects.toMatchObject({
      constraint: "notifications_task_fk",
    });
    for (const statement of [
      "select email_attempts from notifications",
      "update notifications set emailed_at = null",
      "update notifications set recipient_id = recipient_id",
      "delete from notifications",
    ]) {
      await expect(raw("member", ws.alpha, (c) => c.query(statement))).rejects.toMatchObject(DENIED);
    }
  });

  const everyoneWantsEmail = () => owner.query("update users set email_since = now()");

  it("emails no one until they ask, and then only about what is new", async () => {
    const sent: string[] = [];
    const send = () => deliver({ db: worker, sendEmail: async ([one]) => void sent.push(one!.email), deleteFile: null }, 5000);
    const choose = (who: Who, on: boolean) => run(who, (ctx) => wantEmail(ctx, { on }));
    await comment("member", "@Ada @Vic", [ids.admin, ids.viewer]);
    await send();
    expect(await run("admin", wantsEmail)).toBe(false);
    await choose("admin", true);
    expect([await run("admin", wantsEmail), await run("viewer", wantsEmail)]).toEqual([true, false]);
    await send();
    expect(sent).toEqual([]);
    await comment("member", "@Ada @Vic again", [ids.admin, ids.viewer]);
    // Asking twice does not skip what is waiting.
    await choose("admin", true);
    await send();
    expect(sent).toEqual(["ada@example.test"]);
    await comment("member", "@Ada once more", [ids.admin]);
    await choose("admin", false);
    await send();
    expect(sent).toHaveLength(1);
    expect(await inbox("admin")).toHaveLength(3);
  });

  it("lets no one choose for someone else", async () => {
    const { rowCount } = await raw("admin", ws.alpha, (c) => c.query("update users set email_since = now() where id <> $1", [ids.admin]));
    expect(rowCount).toBe(0);
  });

  it("emails each one once, retries failures, and skips what was already read", async () => {
    await everyoneWantsEmail();
    await assign("member", ids.admin);
    await comment("member", "@Vic", [ids.viewer]);
    const sent: NotificationEmail[] = [];
    const sendEmail = async (emails: NotificationEmail[]) => void sent.push(...emails);
    const failMention = async (emails: NotificationEmail[]) => {
      if (emails[0]!.kind === "mentioned") throw new Error("refused");
      sent.push(...emails);
    };
    expect((await deliver({ db: worker, sendEmail: failMention, deleteFile: null }, 5000)).emails).toEqual({ done: 1, failed: 1 });
    expect(sent).toMatchObject([
      { email: "ada@example.test", kind: "assigned", actor_name: "Mia", workspace_slug: "alpha", board_key: "WEB", task_number: 1, task_title: "Fix header" },
    ]);
    expect((await deliver({ db: worker, sendEmail, deleteFile: null }, 5000)).emails).toEqual({ done: 0, failed: 0 });
    await owner.query("update notifications set email_due_at = now()");
    expect((await deliver({ db: worker, sendEmail, deleteFile: null }, 5000)).emails).toEqual({ done: 1, failed: 0 });
    expect(sent.map(({ email }) => email)).toEqual(["ada@example.test", "vic@example.test"]);

    await assign("admin", ids.member);
    await run("member", (ctx) => markRead(ctx, {}));
    expect(await worker.claimEmails(10)).toEqual([]);
  });

  it("sends one email for tasks assigned together, but one for each mention", async () => {
    await everyoneWantsEmail();
    for (const title of ["Two", "Three", "Four", "Five", "Six", "Seven"]) await addTask("member", title);
    const boardId = (await run("member", (ctx) => findBoard(ctx, "WEB")))!.id;
    const all = await run("member", (ctx) => listCards(ctx, boardId));
    const change = { userId: ids.admin, assigned: true };
    await run("member", (ctx) => editTasks(ctx, { boardId, edits: [{ taskIds: all.map(({ id }) => id), change }] }));
    await comment("member", "@Ada one", [ids.admin]);
    await comment("member", "@Ada two", [ids.admin]);
    const sent: number[] = [];
    const sendEmail = async (emails: NotificationEmail[]) => void sent.push(emails.length);
    expect((await deliver({ db: worker, sendEmail, deleteFile: null }, 5000)).emails).toEqual({ done: all.length + 2, failed: 0 });
    expect(sent.sort()).toEqual([1, 1, all.length]);
    expect(await worker.claimEmails(10)).toEqual([]);
  });

  it("keeps retrying email for a week, at least daily", async () => {
    await everyoneWantsEmail();
    await assign("member", ids.admin);
    for (let i = 0; i < 12; i++) {
      expect(await worker.claimEmails(10)).toHaveLength(1);
      const { rows } = await owner.query<{ ok: boolean }>(
        "select email_due_at <= now() + interval '1 day' and email_due_at > now() as ok from notifications",
      );
      expect(rows).toEqual([{ ok: true }]);
      await owner.query("update notifications set email_due_at = now()");
    }
    await owner.query("update notifications set created_at = now() - interval '8 days'");
    expect(await worker.claimEmails(10)).toEqual([]);
  });

  it("never gives the same item to two workers", async () => {
    await everyoneWantsEmail();
    for (let i = 0; i < 20; i++) await comment("member", `@Ada ${i}`, [ids.admin]);
    const claimed = (await Promise.all(Array.from({ length: 5 }, () => worker.claimEmails(5)))).flat().map(({ id }) => id);
    expect(claimed).toHaveLength(new Set(claimed).size);
    expect(claimed.length).toBeGreaterThan(0);
  });
});

describe("the worker role", () => {
  it("is restricted, and can touch no table", async () => {
    await assertRestrictedRole(workerPool, "plank_worker");
    const { rows } = await owner.query<{ name: string }>(
      `select c.oid::regclass::text as name from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
         and (has_table_privilege('plank_worker', c.oid, 'select, insert, update, delete, truncate')
           or has_any_column_privilege('plank_worker', c.oid, 'select, insert, update'))`,
    );
    expect(rows).toEqual([]);
    const functions = await owner.query<{ name: string }>(
      `select p.proname as name from pg_proc p where p.pronamespace = 'app'::regnamespace
         and has_function_privilege('plank_worker', p.oid, 'execute') order by 1`,
    );
    expect(functions.rows.map(({ name }) => name)).toEqual([
      "claim_notification_emails",
      "claim_storage_deletions",
      "expire_uploads",
      "finish_notification_email",
      "finish_storage_deletion",
    ]);
  });
  it("keeps its functions and queue away from the app role", async () => {
    for (const statement of [
      "select * from app.claim_notification_emails(1)",
      "select * from app.claim_storage_deletions(1)",
      "select app.expire_uploads()",
      "select 1 from storage_deletions",
    ]) {
      await expect(raw("admin", ws.alpha, (c) => c.query(statement))).rejects.toMatchObject(DENIED);
    }
  });
});

describe("search", () => {
  const find = async (who: Who, text: string) => (await run(who, (ctx) => searchTasks(ctx, text))).map(({ title }) => title);

  it("finds tasks by key, number and words in any order, archived ones last", async () => {
    await addTask("member", "Header copy 100% done");
    const old = await addTask("member", "Old header");
    await run("member", (ctx) => archiveTask(ctx, { taskId: old }));
    expect(await find("viewer", "web-1")).toEqual(["Fix header"]);
    expect(await find("viewer", "2")).toEqual(["Header copy 100% done"]);
    expect(await find("viewer", "HEADER fix")).toEqual(["Fix header"]);
    expect((await find("viewer", "header")).at(-1)).toBe("Old header");
    expect(await find("viewer", "0%")).toEqual(["Header copy 100% done"]);
    expect(await find("viewer", "_")).toEqual([]);
    expect(await find("viewer", "  ")).toEqual([]);
    expect(await find("viewer", "OPS-1")).toEqual([]);
  });
  it("never crosses workspaces", async () => {
    expect(await find("admin", "header")).toEqual(["Fix header"]);
    expect(await find("other", "header")).toEqual(["Secret header"]);
    expect(await find("other", "WEB-1")).toEqual(["Secret header"]);
  });
});
