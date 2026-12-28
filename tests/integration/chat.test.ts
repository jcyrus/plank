import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTenantDb, type WorkspaceContext } from "@/lib/db/context";
import type { ChatEvent, ChatInput, Draft } from "@/lib/drafts";
import {
  allowChat,
  chatAllowed,
  countCard,
  loadLimits,
  loadReport,
  myAllowance,
  reserveTokens,
  saveLimits,
  settleTokens,
} from "@/services/ai-usage";
import { setBoardMember, setVisibility } from "@/services/access";
import { startChat } from "@/services/chat";
import { UserError } from "@/services/errors";
import { removeMember } from "@/services/members";
import { createPool } from "./database";

const owner = createPool("owner");
const app = createPool("app", 25);
const tenant = createTenantDb(app);

type Who = "admin" | "member" | "viewer" | "outsider";
let ids: Record<Who, string>;
let columns: string[];
let board: string;
let alpha: string;

const run = <T>(who: Who, fn: (ctx: WorkspaceContext) => Promise<T>, slug = "alpha") => tenant.withWorkspace(ids[who], slug, fn);
const total = async () => (await owner.query<{ input: number; output: number; held: number; requests: number; failed: number }>(
  `select coalesce(sum(input_tokens), 0)::int as input, coalesce(sum(output_tokens), 0)::int as output,
     coalesce(sum(reserved_tokens), 0)::int as held, coalesce(sum(requests), 0)::int as requests, coalesce(sum(failed), 0)::int as failed from ai_usage`,
)).rows[0]!;
const limit = (person: number, instance = person) =>
  owner.query("insert into ai_settings (instance_tokens, person_tokens) values ($1, $2) on conflict (singleton) do update set instance_tokens = $1, person_tokens = $2", [instance, person]);

type Step = { text?: string; call?: [name: string, input: object]; error?: Error; delay?: number };
/** Answers each step from the script, using 1,000 tokens in and 100 out. */
function fakeModel(...script: Step[]): MockLanguageModelV4 {
  let at = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const { text, call, error, delay = 0 } = script[at++] ?? { text: "Nothing more." };
      if (error) throw error;
      return {
        stream: simulateReadableStream({
          chunkDelayInMs: delay,
          chunks: [
            { type: "stream-start" as const, warnings: [] },
            ...(text ? [{ type: "text-start" as const, id: "t" }, { type: "text-delta" as const, id: "t", delta: text }, { type: "text-end" as const, id: "t" }] : []),
            ...(call ? [{ type: "tool-call" as const, toolCallId: `c${at}`, toolName: call[0], input: JSON.stringify(call[1]) }] : []),
            {
              type: "finish" as const,
              finishReason: { unified: call ? ("tool-calls" as const) : ("stop" as const), raw: undefined },
              usage: {
                inputTokens: { total: 1000, noCache: 1000, cacheRead: undefined, cacheWrite: undefined },
                outputTokens: { total: 100, text: 100, reasoning: undefined },
              },
            },
          ],
        }),
      };
    },
  });
}
const ask = (text = "Fix the footer", drafts: Draft[] = []): ChatInput => ({ board: "WEB", today: "2026-12-27", messages: [{ role: "user", text }], drafts });
async function chat(who: Who, model: MockLanguageModelV4, input = ask(), signal = new AbortController().signal, slug = "alpha"): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  const send = await startChat({ tenant, userId: ids[who], slug, chat: { model, name: "fake-1" } }, input);
  await send((event) => events.push(event), signal);
  return events;
}
const draftsIn = (events: ChatEvent[]) => events.find((event) => event.type === "drafts")?.drafts ?? [];
const memoryIn = (events: ChatEvent[]) => events.find((event) => event.type === "memory")?.suggestions ?? [];
const propose = (...tasks: object[]): Step => ({ call: ["propose_tasks", { message: "Here.", tasks }] });

beforeEach(async () => {
  await owner.query("truncate workspaces, users, ai_settings cascade");
  const { rows } = await owner.query<{ id: string; email: string }>(
    `insert into users (email, email_verified, name) values
       ('admin@a.test', true, 'Ada'), ('member@a.test', true, 'Milo'), ('viewer@a.test', true, ''), ('outsider@b.test', true, 'Otto')
     returning id, email`,
  );
  ids = Object.fromEntries(rows.map(({ id, email }) => [email.split("@")[0], id])) as Record<Who, string>;
  const made = await owner.query<{ id: string }>(
    "insert into workspaces (slug, name, chat_allowed) values ('alpha', 'Alpha', true), ('bravo', 'Bravo', true) returning id",
  );
  alpha = made.rows[0]!.id;
  const bravo = made.rows[1]!.id;
  await owner.query(
    `insert into memberships (workspace_id, user_id, role) values
       ($1, $3, 'admin'), ($1, $4, 'member'), ($1, $5, 'viewer'), ($2, $4, 'member'), ($2, $6, 'admin')`,
    [alpha, bravo, ids.admin, ids.member, ids.viewer, ids.outsider],
  );
  const { rows: boards } = await owner.query<{ id: string }>(
    "insert into boards (workspace_id, key, name, position) values ($1, 'WEB', 'Website', 'a0'), ($2, 'WEB', 'Secret board', 'a0') returning id",
    [alpha, bravo],
  );
  board = boards[0]!.id;
  const cols = await owner.query<{ id: string }>(
    `insert into columns (workspace_id, board_id, name, position) values
       ($1, $2, 'To do', 'a0'), ($1, $2, 'Doing', 'a1'), ($3, $4, 'Hidden', 'a0') returning id`,
    [alpha, board, bravo, boards[1]!.id],
  );
  columns = cols.rows.map(({ id }) => id);
  await owner.query("insert into labels (workspace_id, name, color) values ($1, 'Bug', 'kelp')", [alpha]);
  await owner.query(
    `insert into tasks (workspace_id, board_id, column_id, number, title, position, created_by) values
       ($1, $2, $3, 1, 'Footer links are broken', 'a0', $4), ($5, $6, $7, 1, 'Footer of a rival', 'a0', $8)`,
    [alpha, board, columns[0], ids.admin, bravo, boards[1]!.id, columns[2], ids.outsider],
  );
  await owner.query(
    `insert into board_memories (workspace_id, board_id, content, version, updated_by) values
       ($1, $2, '- Stack: Next.js and Tailwind\n- Use Bug for regressions', 1, $3),
       ($4, $5, '- Rival secret convention', 1, $6)`,
    [alpha, board, ids.admin, bravo, boards[1]!.id, ids.outsider],
  );
  await limit(1_000_000);
});
afterAll(() => Promise.all([owner.end(), app.end()]));

describe("drafting tasks", () => {
  it("looks for similar tasks, matches names to the board, and saves nothing", async () => {
    const model = fakeModel(
      { call: ["search_tasks", { query: "footer" }] },
      propose(
        { title: " Fix the footer ", description: "Links", column: "doing", labels: ["bug"], assignees: ["ADA"], due_date: "2027-01-08", priority: "high", similar_to: "web-1" },
        { title: "Call Marco", description: "", column: "Later", labels: ["Nope"], assignees: ["Marco"], due_date: "Friday", similar_to: "WEB-99" },
      ),
    );
    const events = await chat("member", model);
    expect(draftsIn(events)).toEqual([
      {
        id: expect.any(String),
        title: "Fix the footer",
        description: "Links",
        columnId: columns[1],
        priority: "high",
        dueDate: "2027-01-08",
        labelIds: [expect.any(String)],
        assigneeIds: [ids.admin],
        similar: { key: "WEB-1", title: "Footer links are broken", archived: false },
        notes: [],
      },
      expect.objectContaining({
        columnId: columns[0],
        labelIds: [],
        assigneeIds: [],
        dueDate: null,
        similar: null,
        notes: [
          "There is no column called Later, so this is in To do.",
          "There is no label called Nope.",
          "No one called Marco is on this board.",
          "Its due date could not be read. Set it yourself if it needs one.",
        ],
      }),
    ]);
    expect(events.at(-1)).toEqual({ type: "done", percent: 0 });
    expect(await total()).toEqual({ input: 2000, output: 200, held: 0, requests: 1, failed: 0 });
    expect((await owner.query("select 1 from tasks")).rowCount).toBe(2);

    // What left Plank: this workspace only, richer board snapshot + memory, and names without addresses.
    const sent = JSON.stringify(model.doStreamCalls.map(({ prompt }) => prompt));
    expect(sent).toContain("Footer links are broken");
    expect(sent).toContain("total_active_tasks");
    expect(sent).toContain("column_counts");
    expect(sent).toContain("Stack: Next.js and Tailwind");
    expect(sent).toContain("Unnamed person");
    expect(sent).not.toMatch(/@a\.test|rival|Rival secret|Secret board|Hidden|Otto/);
    // Nothing the model can call changes a board or saves memory directly.
    expect(model.doStreamCalls[0]!.tools!.map(({ name }) => name)).toEqual([
      "search_tasks",
      "propose_tasks",
      "suggest_memory",
    ]);
  });

  it("emits memory suggestions without saving them and forwards OpenAI providerOptions", async () => {
    const model = fakeModel({
      call: [
        "suggest_memory",
        {
          suggestions: [
            { entry: "Releases ship every Tuesday", reason: "Helps with due dates" },
            { entry: "releases ship every tuesday", reason: "Duplicate" },
          ],
        },
      ],
    });
    const events: ChatEvent[] = [];
    const providerOptions = { openai: { store: false as const, reasoningEffort: "high" as const, reasoningSummary: null } };
    const send = await startChat(
      { tenant, userId: ids.member, slug: "alpha", chat: { model, name: "fake-1", providerOptions } },
      ask("Remember that releases ship every Tuesday"),
    );
    await send((event) => events.push(event), new AbortController().signal);
    expect(memoryIn(events)).toEqual([
      { id: expect.any(String), entry: "Releases ship every Tuesday", reason: "Helps with due dates" },
    ]);
    expect(events.some((event) => event.type === "error")).toBe(false);
    expect(model.doStreamCalls[0]!.providerOptions).toEqual(providerOptions);
    const saved = await owner.query<{ version: number }>(
      "select version from board_memories where workspace_id = $1 and board_id = $2",
      [alpha, board],
    );
    expect(saved.rows[0]?.version).toBe(1);
  });

  it("changes a current draft in place, and removes those left out", async () => {
    const draft = (id: string): Draft => ({ id, title: id, description: "", columnId: columns[0]!, priority: "none", dueDate: null, labelIds: [], assigneeIds: [] });
    const model = fakeModel(propose({ draft: "two", title: "Second", description: "" }, { draft: "two", title: "Copy", description: "" }, { draft: "made-up", title: "New", description: "" }));
    const [second, copy, fresh] = draftsIn(await chat("member", model, ask("Drop the first", [draft("one"), draft("two")])));
    expect(second).toMatchObject({ id: "two", title: "Second" });
    expect(new Set([second!.id, copy!.id, fresh!.id]).size).toBe(3);
    expect(fresh!.id).not.toBe("made-up");
  });

  it("passes on a question, and stops after a few steps", async () => {
    const asked = await chat("member", fakeModel({ text: "Which page?" }));
    expect(asked).toEqual([{ type: "text", delta: "Which page?" }, { type: "done", percent: 0 }]);
    const looping = fakeModel(...Array.from({ length: 9 }, (): Step => ({ call: ["search_tasks", { query: "x" }] })));
    expect(await chat("member", looping)).toContainEqual({ type: "error", message: expect.stringContaining("no usable answer") });
    expect(looping.doStreamCalls).toHaveLength(4);
  });

  it("refuses viewers, outsiders, hidden boards and workspaces that turned it off, before anything is sent", async () => {
    const model = fakeModel();
    await expect(chat("viewer", model)).rejects.toThrow("Viewers can read");
    await expect(chat("outsider", model)).rejects.toThrow("Workspace not found");
    await run("admin", (ctx) => setVisibility(ctx, { boardId: board, visibility: "restricted" }));
    await expect(chat("member", model)).rejects.toThrow("no longer open it");
    await run("admin", (ctx) => setBoardMember(ctx, { boardId: board, userId: ids.member, role: "viewer" }));
    await expect(chat("member", model)).rejects.toThrow("Viewers can read");
    await expect(run("member", (ctx) => allowChat(ctx, { on: false }))).rejects.toThrow(UserError);
    await run("admin", (ctx) => allowChat(ctx, { on: false }));
    expect(await run("viewer", chatAllowed)).toBe(false);
    await expect(chat("admin", model)).rejects.toThrow("turned off");
    expect(model.doStreamCalls).toHaveLength(0);
    expect((await total()).requests).toBe(0);
  });
});

describe("what a request is charged", () => {
  it("is nothing if the service refused it, and the log does not say what was typed", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const events = await chat("member", fakeModel({ error: new Error("bad key for: Fix the footer") }));
    expect(events[0]).toMatchObject({ type: "error" });
    expect(await total()).toEqual({ input: 0, output: 0, held: 0, requests: 1, failed: 1 });
    expect(JSON.stringify(log.mock.calls)).not.toContain("footer");
    log.mockRestore();
  });

  it("is an estimate if the person stopped it, even after they were removed", async () => {
    const stop = new AbortController();
    const send = await startChat({ tenant, userId: ids.member, slug: "alpha", chat: { model: fakeModel({ text: "Long answer", delay: 200 }), name: "fake-1" } }, ask());
    const finished = send(() => undefined, stop.signal);
    await run("admin", (ctx) => removeMember(ctx, { userId: ids.member }));
    stop.abort();
    await finished;
    const { input, held, failed } = await total();
    expect(input).toBeGreaterThan(500);
    expect([held, failed]).toEqual([0, 0]);
  });
});

describe("limits", () => {
  const hold = (who: Who, amount: number, slug?: string) => run(who, (ctx) => reserveTokens(ctx, "fake-1", amount), slug);

  it("cannot be passed by asking many times at once", async () => {
    await limit(100_000, 150_000);
    const mine = await Promise.allSettled(Array.from({ length: 20 }, () => hold("member", 9_000)));
    expect(mine.filter(({ status }) => status === "fulfilled")).toHaveLength(11);
    // The rest of the instance's allowance is shared by everyone else.
    const others = await Promise.allSettled(Array.from({ length: 20 }, () => hold("admin", 9_000)));
    expect(others.filter(({ status }) => status === "fulfilled")).toHaveLength(5);
    expect((await total()).held).toBe(16 * 9_000);
  });

  it("count a person's use in every workspace, and say whose limit it was", async () => {
    await limit(100_000, 150_000);
    await hold("member", 60_000);
    await expect(hold("member", 60_000, "bravo")).rejects.toThrow("your AI allowance");
    await expect(hold("admin", 95_000)).rejects.toThrow("this Plank's AI allowance");
    expect(await run("member", ({ db }) => myAllowance(db), "bravo")).toMatchObject({ ready: true, percent: 60, instanceFull: false });
  });

  it("start again each month, and give back what was held", async () => {
    await limit(100_000);
    const held = await hold("member", 90_000);
    await tenant.withUser(ids.member, (db) => settleTokens(db, held, { input: 10, output: 5, failed: false }));
    expect(await total()).toMatchObject({ input: 10, output: 5, held: 0 });
    // Settling twice, or with figures that cannot be, never releases another request's hold.
    const other = await hold("member", 50_000);
    for (const wrong of [{ ...other, tokens: 60_000 }, { ...other, tokens: -1 }, { ...other, tokens: null as unknown as number }]) {
      await tenant.withUser(ids.member, (db) => settleTokens(db, wrong, { input: 0, output: 0, failed: false }));
    }
    expect(await total()).toMatchObject({ input: 10, held: 50_000 });
    await tenant.withUser(ids.member, (db) => settleTokens(db, other, { input: 0, output: 0, failed: false }));
    await hold("member", 90_000);
    await expect(hold("member", 90_000)).rejects.toThrow(UserError);
    await owner.query("update ai_usage set day = (date_trunc('month', now() at time zone 'utc') - interval '1 day')::date");
    await expect(hold("member", 90_000)).resolves.toMatchObject({ tokens: 90_000 });
  });

  it("keep chat off until an operator sets them", async () => {
    await owner.query("truncate ai_settings");
    await expect(hold("member", 1)).rejects.toThrow("turned off");
    expect(await run("member", ({ db }) => myAllowance(db))).toMatchObject({ ready: false, percent: 0 });
  });
});

describe("the operator's view", () => {
  const as = <T>(who: Who, fn: Parameters<typeof tenant.withUser<T>>[1]) => tenant.withUser(ids[who], fn);

  it("is closed to everyone else, workspace admins included", async () => {
    await run("member", (ctx) => countCard(ctx, "chat", "fake-1"));
    expect(await as("admin", loadReport)).toEqual([]);
    expect(await as("admin", loadLimits)).toBeNull();
    await expect(as("admin", (db) => saveLimits(db, { instance: 1000, person: 100, inputPrice: null, outputPrice: null }))).rejects.toMatchObject({ code: "42501" });
    const direct = (statement: string) => run("admin", ({ db }) => db.execute(statement));
    await expect(direct("select * from ai_settings")).rejects.toMatchObject({ code: "42501" });
    await expect(direct("insert into ai_usage (workspace_id, user_id, day, source, label) select workspace_id, user_id, day, source, label from ai_usage")).rejects.toMatchObject({ code: "42501" });
    await expect(direct("update ai_usage set reserved_tokens = 0")).rejects.toMatchObject({ code: "42501" });
    await expect(direct("delete from ai_usage")).rejects.toMatchObject({ code: "42501" });
    // An admin cannot see how much their colleagues use.
    expect((await direct("select * from ai_usage")).rows).toEqual([]);
  });

  it("shows names and totals without joining any workspace", async () => {
    await owner.query("insert into instance_operators (user_id) values ($1)", [ids.outsider]);
    await chat("member", fakeModel(propose({ title: "A", description: "" })));
    await run("member", (ctx) => countCard(ctx, "chat", "fake-1"));
    await as("outsider", (db) => saveLimits(db, { instance: 5000, person: 500, inputPrice: 2.5, outputPrice: null }));
    expect(await as("outsider", loadLimits)).toEqual({ instanceTokens: 5_000_000, personTokens: 500_000, inputPrice: 2.5, outputPrice: null });
    expect(await as("outsider", loadReport)).toEqual([
      {
        workspaceId: alpha,
        workspace: "Alpha",
        userId: ids.member,
        person: "Milo",
        day: new Date().toISOString().slice(0, 10),
        source: "chat",
        label: "fake-1",
        requests: 1,
        failed: 0,
        input: 1000,
        output: 100,
        reserved: 0,
        cards: 1,
      },
    ]);
    expect(await run("member", ({ db }) => myAllowance(db))).toMatchObject({ chatCards: 1, assistantCards: 0 });
  });
});
