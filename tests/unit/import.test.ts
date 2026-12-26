import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { assign, suggestPeople } from "@/lib/import/bundle";
import { toMarkdown } from "@/lib/import/html";
import { readPlane } from "@/lib/import/plane";

const exported = () => readFile("tests/fixtures/plane-export.json", "utf8");
const md = (html: string) => toMarkdown(html, (id) => (id === "u1" ? "Pat Partner" : undefined));

const api = {
  project: { id: "p", name: "Harbor Shop", identifier: "SHOP" },
  states: [
    { id: "s1", name: "Done", group: "completed", sequence: 1 },
    { id: "s2", name: "Dropped", group: "cancelled", sequence: 2 },
    { id: "s3", name: "Todo", group: "unstarted", sequence: 3 },
    { id: "s4", name: "Unused", group: "backlog", sequence: 4 },
  ],
  labels: [{ id: "l1", name: "Bug" }],
  members: [{ id: "u1", first_name: "Pat", last_name: "Partner", display_name: "pat", email: "Pat@Example.test" }],
  issues: [
    { id: "i2", sequence_id: 2, sort_order: 1, name: "Second", description_html: "<p>Hi</p>", state: "s1", priority: "urgent", assignees: ["gone-1", "u1"], labels: ["l1", "nope"], target_date: "2026-02-03", created_at: "2026-01-02T03:04:05Z" },
    { id: "i1", sequence_id: 1, sort_order: 2, name: "First", description_html: null, state: "s3", priority: null, assignees: [], labels: [], archived_at: "2026-03-01", created_at: "bad" },
    { id: "i3", sequence_id: 3, sort_order: 3, name: "Draft", state: "s2", is_draft: true },
    { id: "i4", sequence_id: 4, sort_order: 4, name: "Fourth", state: "s2", assignees: ["u1"] },
  ],
  comments: { i2: [{ comment_html: "<p>Later</p>", actor: "u1", created_at: "2026-01-04T00:00:00Z" }, { comment_html: "<p>Sooner</p>", actor: "x", created_at: "2026-01-03T00:00:00Z" }] },
  links: { i2: [{ url: "https://example.com/a", title: "" }] },
};

describe("Plane's own export", () => {
  it("reads tasks, people and comments, and says what is left out", async () => {
    const [bundle, ...others] = await readPlane(await exported());
    expect(others).toEqual([]);
    expect(bundle!.project).toEqual({ name: "Harbor Shop", key: "SHOP" });
    // Unknown statuses sit in the middle; Done is last.
    expect(bundle!.statuses).toEqual(["Backlog", "Client check", "Done"]);
    expect(bundle!.people.map(({ name, tasks }) => [name, tasks])).toEqual([["Mia Member", 1], ["Olive Operator", 1], ["Pat Partner", 1]]);
    expect(bundle!.tasks[0]).toEqual({
      key: "SHOP-1", title: "Set up checkout", status: "Done", priority: "high", assignees: ["Olive Operator", "Pat Partner"],
      dueDate: "2026-01-20", archived: false, createdAt: "2026-01-02T03:04:05.678Z", labels: ["Bug"], modules: ["Payments"],
      description: "**Links**\n\n- [Spec \\[final\\]](https://example.com/spec%20%28v2%29)",
      comments: [{ author: "Pat Partner", body: "Looks ready", createdAt: "2026-01-19T09:30:00.000Z" }],
    });
    expect(bundle!.dropped).toEqual([
      "Links to a parent task: 1", "Start dates: 1", "Estimates: 1", "Cycle entries: 1", "Relations between tasks: 1", "Attached files: 2",
    ]);
    expect(bundle!.warnings[0]).toContain("leaves out task descriptions");
  });
  it("splits an export of several projects", async () => {
    const rows = JSON.parse(await exported()) as object[];
    const bundles = await readPlane(JSON.stringify([...rows, { ...rows[0], project_identifier: "OPS", project_name: "Ops" }]));
    expect(bundles.map(({ project, tasks }) => [project.key, tasks.length])).toEqual([["SHOP", 3], ["OPS", 1]]);
  });
});

describe("the API export", () => {
  it("keeps descriptions, board order and emails", async () => {
    const [bundle] = await readPlane(JSON.stringify(api));
    expect(bundle!.statuses).toEqual(["Todo", "Dropped", "Done"]);
    expect(bundle!.tasks.map(({ title }) => title)).toEqual(["Second", "First", "Fourth"]);
    expect(bundle!.people).toEqual([
      { id: "u1", name: "Pat Partner", email: "Pat@Example.test", tasks: 2 },
      { id: "gone-1", name: "Former member gone", email: null, tasks: 1 },
    ]);
    const [second, first] = bundle!.tasks;
    expect(second).toMatchObject({ priority: "urgent", labels: ["Bug"], dueDate: "2026-02-03" });
    expect(second!.description).toBe("Hi\n\n**Links**\n\n- [https://example.com/a](https://example.com/a)");
    expect(second!.comments.map(({ author, body }) => [author, body])).toEqual([["", "Sooner"], ["Pat Partner", "Later"]]);
    expect(first).toMatchObject({ description: "", priority: "none", archived: true, createdAt: null });
    expect(bundle!.dropped).toEqual(["Drafts: 1", "Attached files, cycles, modules and relations, which this file does not include"]);
  });
});

describe("awkward files", () => {
  const issue = (more: object) => ({ id: "x", sequence_id: 9, name: "T", state: "s1", ...more });
  const read = async (issues: object[], more: object = {}) => (await readPlane(JSON.stringify({ ...api, issues, ...more })))[0]!;
  it("shortens what Plank cannot hold, and says so", async () => {
    const long = { comment_html: `<p>${"c".repeat(20_001)}</p>`, actor: "u1" };
    const bundle = await read(
      [issue({ name: "n".repeat(501), description_html: `<p>${"d".repeat(120_000)}</p>` }), issue({ id: "again" })],
      { comments: { x: Array.from({ length: 31 }, () => long) }, links: {} },
    );
    expect(bundle.tasks).toHaveLength(1);
    expect(bundle.tasks[0]!.title).toHaveLength(500);
    expect(bundle.tasks[0]!.description).toHaveLength(95_000);
    expect(bundle.tasks[0]!.comments).toHaveLength(30);
    expect(bundle.dropped).toEqual(expect.arrayContaining([
      "Repeated tasks: 1", "Titles shortened: 1", "Descriptions shortened: 1", "Comments shortened: 31", "Comments over the limit: 1",
    ]));
  });
  it("is not confused by names that mean something in JavaScript", async () => {
    const bundle = await read([issue({ id: "__proto__" }), issue({ id: "constructor", sequence_id: 10 })]);
    expect(bundle.tasks.map(({ comments, description }) => [comments, description])).toEqual([[[], ""], [[], ""]]);
  });
  it.each(["<img", "<mention-component ", "<image-component "])("converts a flood of unclosed %s quickly", (tag) => {
    const start = performance.now();
    md(tag.repeat(20_000).slice(0, 200_000));
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

it.each([
  ["", "is empty"],
  ["not json", "not valid JSON"],
  ["[]", "no tasks"],
  ["null", "does not look like"],
  ['{"issues": 3}', "does not look like"],
  ['[{"a": 1}]', "does not look like"],
  [JSON.stringify({ ...api, issues: [] }), "no tasks"],
  [JSON.stringify(Array.from({ length: 10_001 }, () => 0)), "more than 10,000"],
])("explains a bad file: %.20s", async (content, message) => {
  await expect(readPlane(content)).rejects.toThrow(message);
});

describe("Plane's editor HTML", () => {
  it.each([
    ["<p>Hello <strong>there</strong> <code>x</code></p>", "Hello **there** `x`"],
    ['<ul data-type="taskList"><li class="relative" data-checked="true" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>Done it</p></div></li><li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>Not yet</p></div></li></ul>', "- [x] Done it\n- [ ] Not yet"],
    ['<p>Ask <mention-component entity_identifier="u1" entity_name="user_mention"></mention-component> or <mention-component entity_identifier="zz"></mention-component></p>', "Ask @Pat Partner or @someone"],
    ['<img src="https://example.com/a.png">', "![Image](https://example.com/a.png)"],
    ["<pre><code>a\n  b</code></pre>", "```\na\n  b\n```"],
    ["<table><tbody><tr><th>A</th></tr><tr><td>1<br>2</td></tr></tbody></table>", "| A   |\n| --- |\n| 1 2 |"],
    ["<table><tbody><tr><th><p>A</p></th><th><p>B</p></th></tr><tr><td><p>1</p></td><td><p>2</p></td></tr></tbody></table>", "| A   | B   |\n| --- | --- |\n| 1   | 2   |"],
  ])("converts example %#", (html, expected) => expect(md(html).text).toBe(expected));

  it("marks and counts uploaded images", () => {
    expect(md('<p>See</p><image-component src="8f1c" width="10"></image-component>')).toEqual({ text: "See\n\n_Image not imported_", images: 1 });
  });
});

describe("matching people", () => {
  const members = [
    { id: "a", name: "Pat Partner", email: "pat@example.test" },
    { id: "b", name: "Sam Lee", email: "sam1@example.test" },
    { id: "c", name: "Sam Lee", email: "sam2@example.test" },
  ];
  const person = (id: string, name: string, email: string | null = null) => ({ id, name, email, tasks: 1 });
  it("prefers email, then a unique full name, and never guesses between two", () => {
    expect(
      suggestPeople([person("1", "Someone Else", "PAT@example.test"), person("2", " pat  partner "), person("3", "Sam Lee"), person("4", "Pat")], members),
    ).toEqual({ "1": "a", "2": "a", "3": null, "4": null });
  });
  it("gives the task to everyone matched, once each", () => {
    expect(assign({ assignees: ["x", "y", "z", "w"] }, { x: null, y: "a", z: "b", w: "a" })).toEqual({ assigneeIds: ["a", "b"], unmatched: ["x"] });
    expect(assign({ assignees: ["x"] }, { x: null })).toEqual({ assigneeIds: [], unmatched: ["x"] });
  });
});
