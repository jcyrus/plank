import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTenantDb, type WorkspaceContext } from "@/lib/db/context";
import type { ChatEvent, ChatInput, Draft } from "@/lib/drafts";
import {
  allowChat,
  allowChatReading,
  chatAllowed,
  countCard,
  loadLimits,
  loadReport,
  monthlyTotals,
  myAllowance,
  reserveTokens,
  saveLimits,
  settleTokens,
} from "@/services/ai-usage";
import { setBoardMember, setVisibility } from "@/services/access";
import { listSidebarBoards } from "@/services/boards";
import { startChat } from "@/services/chat";
import { createReader, estimate, READ_BUDGET } from "@/services/chat-reading";
import { addOnce, deleteChat, keepSuggestions, listChats, loadSavedChat, renameChat } from "@/services/chats";
import { UserError } from "@/services/errors";
import { removeMember } from "@/services/members";
import { addRow, loadTable, setCell } from "@/services/page-tables";
import { archivePage, createPage } from "@/services/pages";
import { addComment, createTask } from "@/services/tasks";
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
const ask = (message = "Fix the footer", drafts: Draft[] = [], chatId?: string): ChatInput => ({ board: "WEB", today: "2026-12-27", messageId: crypto.randomUUID(), message, drafts, chatId });

async function chat(who: Who, model: MockLanguageModelV4, input = ask(), signal = new AbortController().signal, slug = "alpha"): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  const send = await startChat({ tenant, userId: ids[who], slug, chat: { model, name: "fake-1" } }, input);
  await send((event) => events.push(event), signal);
  return events;
}
const draftsIn = (events: ChatEvent[]) => events.find((event) => event.type === "drafts")?.drafts ?? [];
const memoryIn = (events: ChatEvent[]) => events.find((event) => event.type === "memory")?.suggestions ?? [];
const chatIn = (events: ChatEvent[]) => events.find((event) => event.type === "chat")!.id;
const open = (who: Who, chatId: string) => run(who, (ctx) => loadSavedChat(ctx, board, chatId));
/** Everything that reached the AI service. */
const sentTo = (model: MockLanguageModelV4) => JSON.stringify(model.doStreamCalls.map(({ prompt }) => prompt));
const toolsOf = (model: MockLanguageModelV4) => model.doStreamCalls[0]!.tools!.map(({ name }) => name);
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
        fromContent: false,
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
    expect(asked).toEqual([
      { type: "chat", id: expect.any(String), title: "Fix the footer" },
      { type: "status", text: "Answering" },
      { type: "text", delta: "Which page?" },
      { type: "done", percent: 0 },
    ]);
    const looping = fakeModel(...Array.from({ length: 9 }, (): Step => ({ call: ["search_tasks", { query: "x" }] })));
    expect(await chat("member", looping)).toContainEqual({ type: "error", message: expect.stringContaining("no usable answer") });
    expect(looping.doStreamCalls).toHaveLength(4);
  });

  it("refuses outsiders, hidden boards and workspaces that turned it off, before anything is sent", async () => {
    const model = fakeModel();
    await expect(chat("outsider", model)).rejects.toThrow("Workspace not found");
    await run("admin", (ctx) => setVisibility(ctx, { boardId: board, visibility: "restricted" }));
    await expect(chat("member", model)).rejects.toThrow("no longer open it");
    await expect(run("member", (ctx) => allowChat(ctx, { on: false }))).rejects.toThrow(UserError);
    await run("admin", (ctx) => allowChat(ctx, { on: false }));
    expect(await run("viewer", chatAllowed)).toBe(false);
    await expect(chat("admin", model)).rejects.toThrow("turned off");
    expect(model.doStreamCalls).toHaveLength(0);
    expect((await total()).requests).toBe(0);
    // A refused message is not saved either.
    expect((await owner.query("select 1 from chats")).rowCount).toBe(0);
  });
});

describe("saved chats", () => {
  it("go on from what the database holds, and give each answer its place", async () => {
    const chatId = chatIn(await chat("member", fakeModel({ text: "Which page?" })));
    const model = fakeModel({ text: "Thanks." });
    await chat("member", model, ask("The home page", [], chatId));
    expect(model.doStreamCalls[0]!.prompt.slice(1)).toMatchObject([
      { role: "user", content: [{ text: "Fix the footer" }] },
      { role: "assistant", content: [{ text: "Which page?" }] },
      { role: "user", content: [{ text: "The home page" }] },
    ]);
    expect((await open("member", chatId))!.messages.map(({ role, text, complete }) => [role, text, complete])).toEqual([
      ["user", "Fix the footer", true],
      ["assistant", "Which page?", true],
      ["user", "The home page", true],
      ["assistant", "Thanks.", true],
    ]);
    // Two windows at once: both questions are kept, and each answer follows its own.
    const both = await Promise.all(["One", "Two"].map((text) => chat("member", fakeModel({ text: `Re ${text}`, delay: 20 }), ask(text, [], chatId))));
    expect(both.map((events) => events.at(-1)!.type)).toEqual(["done", "done"]);
    const texts = (await open("member", chatId))!.messages.slice(4).map(({ text }) => text);
    expect([["One", "Re One", "Two", "Re Two"], ["Two", "Re Two", "One", "Re One"]]).toContainEqual(texts);
  });

  it("belong to one person only, whoever asks and however", async () => {
    const chatId = chatIn(await chat("member", fakeModel({ text: "Secret plan" })));
    await owner.query("insert into instance_operators (user_id) values ($1)", [ids.admin]);
    await expect(chat("admin", fakeModel(), ask("Hello", [], chatId))).rejects.toThrow("no longer exists");
    await expect(run("admin", (ctx) => renameChat(ctx, { chatId, title: "Mine" }))).rejects.toThrow("no longer exists");
    for (const who of ["admin", "viewer"] as const) {
      expect(await open(who, chatId)).toBeNull();
      expect(await run(who, (ctx) => listChats(ctx, board))).toEqual([]);
      const direct = (statement: string) => run(who, ({ db }) => db.execute(statement));
      expect((await direct("select * from chats")).rows).toEqual([]);
      expect((await direct("select * from chat_messages")).rows).toEqual([]);
      expect((await direct("delete from chats")).rowCount).toBe(0);
      await expect(
        direct(`insert into chat_messages (workspace_id, chat_id, seq, text) values ('${alpha}', '${chatId}', 9, 'Forged')`),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        direct(`insert into chats (workspace_id, board_id, user_id, title) values ('${alpha}', '${board}', '${ids.member}', 'Forged')`),
      ).rejects.toMatchObject({ code: "42501" });
    }
    await run("admin", (ctx) => deleteChat(ctx, { chatId }));
    expect(await open("member", chatId)).not.toBeNull();
    // Their own chat from another workspace is not found here.
    expect(await run("member", ({ db }) => db.execute("select * from chats"), "bravo")).toMatchObject({ rows: [] });
  });

  it("are out of reach without access to the board, and gone once the person leaves", async () => {
    const chatId = chatIn(await chat("member", fakeModel({ text: "Hello" })));
    await run("admin", (ctx) => setVisibility(ctx, { boardId: board, visibility: "restricted" }));
    expect(await open("member", chatId)).toBeNull();
    expect((await run("member", ({ db }) => db.execute("select * from chat_messages"))).rows).toEqual([]);
    await run("admin", (ctx) => removeMember(ctx, { userId: ids.member }));
    expect((await owner.query("select 1 from chats union all select 1 from chat_messages")).rowCount).toBe(0);
  });

  it("are never open to a guest", async () => {
    await owner.query("insert into board_guests (workspace_id, board_id, user_id) values ($1, $2, $3)", [alpha, board, ids.outsider]);
    await expect(chat("outsider", fakeModel())).rejects.toThrow("Chat is unavailable");
    await expect(
      run("outsider", ({ db }) => db.execute(`insert into chats (workspace_id, board_id, user_id, title) values ('${alpha}', '${board}', '${ids.outsider}', 'Hi')`)),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("can be renamed and deleted, also while an answer is on its way", async () => {
    const chatId = chatIn(await chat("member", fakeModel({ text: "Hello" })));
    await run("member", (ctx) => renameChat(ctx, { chatId, title: "Footer" }));
    expect(await run("member", (ctx) => listChats(ctx, board))).toEqual([{ id: chatId, title: "Footer" }]);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const send = await startChat({ tenant, userId: ids.member, slug: "alpha", chat: { model: fakeModel({ text: "Late" }), name: "fake-1" } }, ask("More", [], chatId));
    await run("member", (ctx) => deleteChat(ctx, { chatId }));
    await send(() => undefined, new AbortController().signal);
    expect((await owner.query("select 1 from chats union all select 1 from chat_messages")).rowCount).toBe(0);
    expect((await total()).held).toBe(0);
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("keep what came of a stopped answer, which can be asked for again", async () => {
    const stop = new AbortController();
    const question = ask();
    const events: ChatEvent[] = [];
    const send = await startChat({ tenant, userId: ids.member, slug: "alpha", chat: { model: fakeModel({ text: "Half an ans", delay: 60 }), name: "fake-1" } }, question);
    await send((event) => {
      events.push(event);
      if (event.type === "text") stop.abort();
    }, stop.signal);
    const chatId = chatIn(events);
    expect((await open("member", chatId))!.messages[1]).toMatchObject({ text: "Half an ans", complete: false });
    const model = fakeModel({ text: "A whole answer" });
    // Even if the browser never heard which chat it went to.
    await chat("member", model, question);
    expect(sentTo(model)).not.toContain("Half an ans");
    expect((await open("member", chatId))!.messages).toMatchObject([{ text: "Fix the footer" }, { text: "A whole answer", complete: true }]);
    await expect(chat("member", fakeModel(), question)).rejects.toThrow("already has an answer");
  });

  it("can be tried again after a failure, without repeating the question", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const question = ask();
    const chatId = chatIn(await chat("member", fakeModel({ error: new Error("down") }), question));
    log.mockRestore();
    // Another window went on meanwhile. Each question still gets its own answer.
    await chat("member", fakeModel({ text: "Other answer" }), ask("Other", [], chatId));
    const model = fakeModel({ text: "Back" });
    await chat("member", model, { ...question, chatId });
    expect(sentTo(model)).not.toContain("Other");
    expect((await open("member", chatId))!.messages.map(({ text }) => text)).toEqual(["Fix the footer", "Back", "Other", "Other answer"]);
    // A colleague cannot reach it by the message either.
    await expect(chat("admin", fakeModel(), question)).rejects.toThrow();
  });

  it("save text that Postgres would refuse as it is", async () => {
    const events = await chat("member", fakeModel(propose({ title: `${"x".repeat(499)}😀`, description: "a\u0000b" })), ask("Odd \u0000 text"));
    expect(events.at(-1)!.type).toBe("done");
    expect((await open("member", chatIn(events)))!.drafts[0]!.description).toBe("ab");
  });

  it("remember edits and discards, and never add a draft twice", async () => {
    const events = await chat("member", fakeModel(propose({ title: "One", description: "" }, { title: "Two", description: "" }, { title: "Three", description: "" })));
    const chatId = chatIn(events);
    const [one, two, three] = draftsIn(events);
    const add = () =>
      run("member", (ctx) => addOnce(ctx, { chatId, draftId: one!.id, title: "One" }, () => createTask(ctx, { columnId: columns[0]!, title: "One" })));
    const added = await Promise.all([add(), add(), add()]);
    expect(new Set(added.map(({ key }) => key)).size).toBe(1);
    expect((await owner.query("select 1 from tasks where title = 'One'")).rowCount).toBe(1);

    // A browser that has not heard of the task yet cannot bring its draft back.
    await run("member", (ctx) => keepSuggestions(ctx, { chatId, drafts: [one!, { ...two!, title: "Two, edited" }], memory: [], removed: [three!.id] }));
    expect((await open("member", chatId))!.drafts).toMatchObject([{ id: one!.id, added: { key: added[0]!.key } }, { id: two!.id, title: "Two, edited" }]);
    expect(JSON.stringify(await open("member", chatId))).not.toContain(three!.id);
    await expect(run("admin", (ctx) => keepSuggestions(ctx, { chatId, drafts: [], memory: [], removed: [] }))).rejects.toThrow("no longer exists");
  });
});

it("tells the sidebar about someone's own chats only", async () => {
  await chat("member", fakeModel({ text: "Yes" }));
  const shown = async (who: "member" | "admin") => (await run(who, listSidebarBoards)).find(({ key }) => key === "WEB")!.hasChats;
  expect(await shown("member")).toBe(true);
  expect(await shown("admin")).toBe(false);
});

describe("a chat in two windows", () => {
  const two = async () => {
    const events = await chat("member", fakeModel(propose({ title: "One", description: "" }, { title: "Two", description: "" })));
    return { chatId: chatIn(events), drafts: draftsIn(events) };
  };
  const add = (chatId: string, draftId: string) =>
    run("member", (ctx) => addOnce(ctx, { chatId, draftId, title: "One" }, () => createTask(ctx, { columnId: columns[0]!, title: "One" })));

  it("keeps drafts and notes that the other window has not seen", async () => {
    const { chatId, drafts } = await two();
    const memory = { suggestions: [{ entry: "Ship on Tuesdays" }] };
    await chat("member", fakeModel({ call: ["suggest_memory", memory] }, { text: "Noted" }), ask("Note it", [], chatId));
    const note = (await open("member", chatId))!.memory[0]!;
    await run("member", (ctx) => keepSuggestions(ctx, { chatId, drafts: [], memory: [{ ...note, saved: true }], removed: [] }));
    await run("member", (ctx) => keepSuggestions(ctx, { chatId, drafts: [{ ...drafts[0]!, title: "Edited" }], memory: [note], removed: [] }));
    const after = (await open("member", chatId))!;
    expect(after.drafts.map(({ title }) => title)).toEqual(["Edited", "Two"]);
    expect(after.memory).toMatchObject([{ entry: "Ship on Tuesdays", saved: true }]);
  });

  it("gives a draft that was added meanwhile a new start", async () => {
    const { chatId, drafts } = await two();
    await add(chatId, drafts[0]!.id);
    const events = await chat("member", fakeModel(propose({ draft: drafts[0]!.id, title: "One, urgent", description: "" })), ask("Make it urgent", drafts, chatId));
    const [shown] = draftsIn(events);
    expect(shown!.id).not.toBe(drafts[0]!.id);
    expect((await open("member", chatId))!.drafts.map(({ id }) => id)).toEqual([drafts[0]!.id, shown!.id]);
  });

  it("adds nothing from a chat that was deleted", async () => {
    const { chatId, drafts } = await two();
    await run("member", (ctx) => deleteChat(ctx, { chatId }));
    await expect(add(chatId, drafts[0]!.id)).rejects.toThrow("no longer exists");
  });
});

describe("answering questions", () => {
  const SECRET = "The launch code is heron";
  async function write() {
    const page = await run("admin", (ctx) => createPage(ctx, { boardId: board, parentId: null, title: "Launch guide", body: SECRET }));
    const task = await run("admin", (ctx) => createTask(ctx, { columnId: columns[0]!, title: "Launch", description: "Ask for the heron", dueDate: "2027-02-03", assigneeIds: [ids.admin] }));
    const { rows } = await owner.query<{ id: string }>("select id from tasks where title = 'Launch'");
    await run("admin", (ctx) => addComment(ctx, { taskId: rows[0]!.id, body: "The heron flies at noon", mentions: [] }));
    return { pageId: page.id, key: task.key };
  }
  const allow = () => run("admin", (ctx) => allowChatReading(ctx, { on: true }));

  it("knows names and titles only until an admin allows more", async () => {
    await write();
    const model = fakeModel({ call: ["read_page", { id: "x" }] }, { text: "I cannot read that." });
    await chat("member", model);
    expect(toolsOf(model)).toEqual(["search_tasks", "propose_tasks", "suggest_memory"]);
    expect(sentTo(model)).not.toMatch(/heron|Launch guide|2027-02-03/);
    await expect(run("member", (ctx) => allowChatReading(ctx, { on: true }))).rejects.toThrow(UserError);
    await allow();
    // Turning chat off takes this back too.
    await run("admin", (ctx) => allowChat(ctx, { on: false }));
    await expect(allow()).rejects.toThrow("Allow chat in Plank first");
    await run("admin", (ctx) => allowChat(ctx, { on: true }));
    const later = fakeModel();
    await chat("member", later);
    expect(toolsOf(later)).not.toContain("read_page");
  });

  it("reads pages and tasks, and records what it read", async () => {
    const { pageId, key } = await write();
    await allow();
    const model = fakeModel(
      { text: "Let me look.", call: ["search_pages", { query: "heron" }] },
      { call: ["read_page", { id: pageId }] },
      { call: ["get_task", { key }] },
      { text: "It is heron." },
    );
    const events = await chat("member", model, ask("What is the launch code?"));
    const sent = sentTo(model);
    for (const text of [SECRET, "Ask for the heron", "The heron flies at noon", "2027-02-03"]) expect(sent).toContain(text);
    expect(sent).not.toMatch(/@a\.test/);
    const sources = [
      { kind: "page", id: pageId, title: "Launch guide" },
      { kind: "task", key, number: 2, title: "Launch" },
    ];
    expect(events.filter((event) => event.type === "sources").at(-1)).toEqual({ type: "sources", sources });
    expect((await open("member", chatIn(events)))!.messages[1]).toEqual({ id: expect.any(String), role: "assistant", text: "Let me look.\n\nIt is heron.", sources, complete: true });
    expect((await total()).held).toBe(0);
  });

  it("reads tables as rows, with people by name", async () => {
    const { id } = await run("admin", (ctx) => createPage(ctx, { boardId: board, parentId: null, title: "Accounts", body: "", kind: "table" }));
    await owner.query("insert into page_columns (workspace_id, page_id, name, type, position) values ($1, $2, 'Owner', 'person', 'z0')", [alpha, id]);
    const { columns: made } = await run("admin", (ctx) => loadTable(ctx, board, id));
    const row = await run("admin", (ctx) => addRow(ctx, { pageId: id, aboveId: null }));
    for (const [column, value] of [[made[0]!, "Acme | Co"], [made[1]!, ids.viewer]] as const)
      await run("admin", (ctx) => setCell(ctx, { pageId: id, rowId: row.id, columnId: column.id, value }));
    await allow();
    const model = fakeModel({ call: ["read_page", { id }] }, { text: "Done" });
    await chat("member", model);
    // The viewer has no name, and their address must not stand in for it.
    expect(sentTo(model)).toContain(JSON.stringify(JSON.stringify("| Acme \\| Co | Unnamed person |").slice(1, -1)).slice(1, -1).replaceAll("\\\\\\\\", "\\\\"));
    expect(sentTo(model)).not.toContain("viewer@a.test");
  });

  it("stays on this board, and says when something is archived", async () => {
    const { pageId } = await write();
    await allow();
    const other = await owner.query<{ id: string }>("insert into boards (workspace_id, key, name, position) values ($1, 'OPS', 'Ops', 'a1') returning id", [alpha]);
    const elsewhere = await run("admin", (ctx) => createPage(ctx, { boardId: other.rows[0]!.id, parentId: null, title: "Elsewhere", body: "Ops only" }));
    await run("admin", (ctx) => archivePage(ctx, { pageId }));
    const model = fakeModel({ call: ["read_page", { id: elsewhere.id }] }, { call: ["get_task", { key: "OPS-1" }] }, { call: ["read_page", { id: pageId }] }, { text: "Done" });
    const events = await chat("member", model);
    expect(sentTo(model)).not.toContain("Ops only");
    expect(sentTo(model)).toContain("There is no such page on this board");
    expect(sentTo(model)).toContain("Only tasks on WEB can be read");
    expect(sentTo(model)).toContain("archived");
    expect(events.filter((event) => event.type === "sources")).toHaveLength(1);
  });

  it("reads only so much for one answer, and can go on where it left off", async () => {
    const body = `${"é".repeat(8_000)}${"z".repeat(40_000)}`;
    const { id } = await run("admin", (ctx) => createPage(ctx, { boardId: board, parentId: null, title: "Long", body }));
    await allow();
    const reader = createReader((read) => run("member", read), { id: board, key: "WEB", name: "Website", visibility: "workspace" } as Parameters<typeof createReader>[1]);
    const first = (await reader.readPage(id)) as { text: string; continue_from: number };
    expect(body.startsWith(first.text)).toBe(true);
    expect(first.continue_from).toBe(first.text.length);
    expect(reader.spent()).toBeLessThanOrEqual(READ_BUDGET + 1);
    expect(await reader.readPage(id, first.continue_from)).toContain("No room is left");
    // Asked for all at once, they share the same room, and what was not read is not listed.
    for (let at = 0; at < 30; at += 1) await run("admin", (ctx) => createTask(ctx, { columnId: columns[0]!, title: `${at} ${"T".repeat(300)}`, description: "d".repeat(2_000) }));
    const many = createReader((read) => run("member", read), { id: board, key: "WEB", name: "Website", visibility: "workspace" } as Parameters<typeof createReader>[1]);
    const found = await Promise.all(Array.from({ length: 30 }, (_, at) => many.getTask(`WEB-${at + 2}`)));
    const read = found.filter((one) => typeof one !== "string");
    expect(read.length).toBe(many.sources.length);
    expect(read.every((one) => (one as { description: string }).description)).toBe(true);
    expect(estimate(JSON.stringify(read))).toBeLessThanOrEqual(READ_BUDGET + 200);
  });

  it("sends nothing it read before once reading is off again", async () => {
    await write();
    await allow();
    const first = await chat("member", fakeModel({ text: "The code is heron" }), ask("What is the code?"));
    const chatId = chatIn(first);
    const made = await chat("member", fakeModel(propose({ title: "Launch", description: "Say heron" })), ask("Draft it", [], chatId));
    await run("admin", (ctx) => allowChatReading(ctx, { on: false }));
    const model = fakeModel(propose({ title: "Another", description: "" }));
    const events = await chat("member", model, ask("And one more", draftsIn(made), chatId));
    expect(sentTo(model)).not.toContain("heron");
    expect(sentTo(model)).toContain("What is the code?");
    // The draft is kept, though the model was not told of it.
    expect(draftsIn(events).map(({ title }) => title)).toEqual(["Launch", "Another"]);
    await allow();
    const again = fakeModel({ text: "Yes" });
    await chat("member", again, ask("Again?", [], chatId));
    expect(sentTo(again)).toContain("The code is heron");
  });

  it("does not pass on the address Plank wrote for someone without a name", async () => {
    const { id } = await run("admin", (ctx) => createPage(ctx, { boardId: board, parentId: null, title: "Who", body: "Ask @viewer@a.test. Then go." }));
    await allow();
    const model = fakeModel({ call: ["read_page", { id }] }, { text: "Done" });
    await chat("member", model);
    expect(sentTo(model)).toContain("Ask @Unnamed person. Then go.");
  });

  it("lets viewers ask, but not draft", async () => {
    await write();
    await allow();
    const model = fakeModel({ call: ["propose_tasks", { message: "Here", tasks: [{ title: "Sneaky", description: "" }] }] }, { text: "I cannot draft for you." });
    const events = await chat("viewer", model);
    expect(toolsOf(model)).toEqual(["search_tasks", "get_task", "search_pages", "read_page"]);
    expect(draftsIn(events)).toEqual([]);
    expect(events.at(-1)!.type).toBe("done");
    // The same goes for a member who may only read this board.
    await run("admin", (ctx) => setBoardMember(ctx, { boardId: board, userId: ids.member, role: "viewer" }));
    const limited = fakeModel({ text: "Hi" });
    await chat("member", limited);
    expect(toolsOf(limited)).not.toContain("propose_tasks");
    const looping = fakeModel(...Array.from({ length: 9 }, (): Step => ({ call: ["search_tasks", { query: "x" }] })));
    await chat("viewer", looping);
    expect(looping.doStreamCalls.at(-1)!.toolChoice).toEqual({ type: "none" });
  });
});

describe("what a request is charged", () => {
  it("is nothing if the service refused it, and the log does not say what was typed", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const events = await chat("member", fakeModel({ error: new Error("bad key for: Fix the footer") }));
    expect(events[1]).toMatchObject({ type: "error" });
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
    expect(await as("admin", monthlyTotals)).toEqual({ tokens: 0, requests: 0, cards: 0 });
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
    expect(await as("outsider", monthlyTotals)).toEqual({ tokens: 1100, requests: 0, cards: 1 });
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
