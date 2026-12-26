import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/import/csv";
import { readJira } from "@/lib/import/jira";
import { wikiToMarkdown } from "@/lib/import/jira-wiki";

const sample = readFileSync("tests/fixtures/jira-export.csv", "utf8");
const wiki = (text: string) => wikiToMarkdown(text, (id) => (id === "7:a" ? "Ann [A]" : undefined)).text;

describe("CSV", () => {
  it("reads quotes, line breaks, empty fields and any line ending", () => {
    expect(parseCsv('a,"b ""x"", y",\r\n"l1\nl2",,z\n\n,', ",")).toEqual([["a", 'b "x", y', ""], ["l1\nl2", "", "z"], ["", ""]]);
    expect(parseCsv('a;"open', ";")).toEqual([["a", "open"]]);
    expect(parseCsv("", ",")).toEqual([]);
  });
});

describe("Jira export", () => {
  it("reads tasks in board order, with people, dates, labels and comments", async () => {
    const [bundle, ...more] = await readJira(sample);
    expect(more).toEqual([]);
    expect(bundle!.project).toEqual({ name: "Pier Cafe", key: "PIER" });
    expect(bundle!.tasks.map(({ key }) => key)).toEqual(["PIER-3", "PIER-2", "PIER-4", "PIER-5"]);
    // The most used finished status comes last.
    expect(bundle!.statuses).toEqual(["On hold", "Closed", "Shipped"]);
    expect(bundle!.people).toEqual([
      { id: "70:mia", name: "Mia Member", email: null, tasks: 1 },
      { id: "70:sam", name: "Sam Supplier", email: null, tasks: 1 },
    ]);
    expect(bundle!.tasks[0]).toMatchObject({ priority: "medium", assignees: ["70:sam"], dueDate: "2026-01-31", extras: ["Bug", "Opening week"], comments: [] });
    expect(bundle!.tasks[1]).toEqual({
      key: "PIER-2", title: "Send the invoice", status: "Shipped", priority: "urgent", assignees: ["70:mia"], dueDate: null, archived: false,
      createdAt: new Date(2026, 0, 5, 9, 7).toISOString(), labels: ["billing", "Office"], extras: ["Task"],
      description: "## Steps\n\n- Open **Billing**\n  - Press `Send|All`  \n    See [the guide](https://example.com/a_%28b%29), @Rae Reporter said \"yes\"",
      comments: [
        { author: "Rae Reporter", body: "Paid; thanks!", createdAt: new Date(2026, 0, 6, 0, 30).toISOString() },
        { author: "", body: "*Image not imported*", createdAt: new Date(2026, 0, 7, 13, 0).toISOString() },
      ],
    });
    expect(bundle!.tasks[2]!.priority).toBe("none");
    expect(bundle!.dropped).toEqual(expect.arrayContaining(["Relations between tasks: 1", "Attached files: 1", "Region: 1", "Links to a parent task: 1", "Uploaded images: 1", "Reporters: 4"]));
    expect(bundle!.warnings).toEqual([]);
  });

  it.each([
    [",", "2026-03-04 10:00", "2026-03-04", 0],
    [";", "04.03.26 10:00", "2026-03-04", 1],
    [";", "31.03.2026 10:00", "2026-03-31", 0],
    [",", "3/31/26 10:00 PM", "2026-03-31", 0],
    ["\t", "4-March-2026", "2026-03-04", 0],
  ])("reads files separated by %j with dates like %s", async (separator, date, dueDate, warnings) => {
    const [bundle] = await readJira([["Issue key", "Summary", "Status", "Due Date"], ["A-1", "x", "To do", date]].map((row) => row.join(separator)).join("\r\n"));
    expect(bundle!.tasks[0]!.dueDate).toBe(dueDate);
    expect(bundle!.warnings).toHaveLength(warnings);
  });

  it("reports dates it cannot read, and splits projects", async () => {
    const bundles = await readJira("Issue key,Summary,Status,Due date\nA-1,x,Todo,31/Feb/26\nB-1,y,Todo,soon\nB-2,z,Todo,");
    expect(bundles.map(({ project, tasks, dropped }) => [project.key, tasks.length, tasks[0]!.dueDate, dropped])).toEqual([
      ["A", 1, null, ["Dates that could not be read: 1"]],
      ["B", 2, null, ["Dates that could not be read: 1"]],
    ]);
  });

  it("ignores blank and repeated header rows, and mentions rows without a key", async () => {
    const [bundle, ...more] = await readJira("Issue key,Summary,Status\nA-1,x,Todo\n,,\n , ,\nIssue key,Summary,Status\nA-2,y,Todo\n,lost,Todo");
    expect(more).toEqual([]);
    expect(bundle!.tasks.map(({ key }) => key)).toEqual(["A-1", "A-2"]);
    expect(bundle!.warnings).toEqual(["Rows without an issue key are left out: 1."]);
  });

  it("lists everything it leaves out", async () => {
    const [bundle] = await readJira(
      [
        "Issue key,Summary,Status,Issue Type,Parent key,Parent summary,Resolution,Creator,Priority,Security Level,Time Spent,Assignee,Assignee Id,Comment,Comment,Comment",
        "A-1,x,Todo,Sub-task,A-9,Big,Won't Do,Bob,Weird,Staff,60,Ann,7:a,01/Feb/26 9:00 AM;7:z;hi [~accountid:7:y],99/juil/26 9:00;7:a;late,plain",
      ].join("\n"),
    );
    expect(bundle!.dropped.toSorted()).toEqual([
      "Resolutions: 1", "Links to a parent task: 1", "Time spent: 1", "Priorities Plank does not know: 1",
      "Comment authors the file does not name: 1", "Mentions of people the file does not name: 1", "Dates that could not be read: 1",
      "Comment authors and dates: 1", "Creators, votes and dates of last changes",
    ].toSorted());
    expect(bundle!.warnings[0]).toContain("security level");
    expect(bundle!.tasks[0]!.comments).toContainEqual({ author: "Ann", body: "late", createdAt: null });
  });

  it("warns that a service project's internal notes will be visible", async () => {
    const [bundle] = await readJira("Issue key,Summary,Status,Project type\nA-1,x,Todo,service_desk");
    expect(bundle!.warnings[0]).toContain("internal notes");
  });

  it.each([
    ["", "is empty"],
    ["Name,Email\na,b", "does not look like a Jira export"],
    ["Issue key,Summary,Status\n", "no tasks"],
    [`Issue key,Summary,Status\n${"A-1,x,y\n".repeat(10_001)}`, "more than 10,000 tasks"],
  ])("explains a file it cannot use (%#)", async (content, message) => {
    await expect(readJira(content)).rejects.toThrow(message);
  });

  it("splits a very long comment instead of cutting it", async () => {
    const body = `${"a".repeat(15_000)}\n${"b".repeat(15_000)}`;
    const [bundle] = await readJira(`Issue key,Summary,Status,Comment\nA-1,x,Todo,"01/Feb/26 9:00 AM;7:a;${body}"`);
    const [first, second] = bundle!.tasks[0]!.comments;
    expect(first!.body + second!.body).toBe(body.replace("\n", "  \n"));
    expect(Date.parse(second!.createdAt!) - Date.parse(first!.createdAt!)).toBe(1);
  });
});

describe("wiki markup", () => {
  it.each([
    ["*bold* _it_ -gone- +under+ a*b*c 2*3", "**bold** _it_ ~~gone~~ under a*b*c 2*3"],
    ["un{*}believ{*}able {color:#ff0000}red{color}", "un*believ*able red"],
    ["a well-known, re-used -x", "a well-known, re-used -x"],
    ["about ~5 or ~6 <b>", "about \\~5 or \\~6 \\<b>"],
    ["{{a*b*}} and {{/x/{id}}}", "`a*b*` and `/x/{id}`"],
    ["[~accountid:7:a] [~accountid:9]", "@Ann \\[A\\] @someone"],
    ["[https://x.test/a_b_c]", "[https://x.test/a_b_c](https://x.test/a_b_c)"],
    ["[+Site+|https://x.test] https://x.test/*a*.", "[Site](https://x.test) https://x.test/*a*."],
    ["[click|javascript:alert(1)] [note]", "[click|javascript:alert(1)] [note]"],
    ["!https://x.test/p.png|width=5! !shot 1.png! wow!", "![Image](https://x.test/p.png) *Image not imported* wow!"],
    ["[^my file.pdf]", "*my file.pdf* (file not imported)"],
    ["one\ntwo\n\nthree", "one  \ntwo\n\nthree"],
    ["text\n---\n----", "text  \n\\---\n\n---"],
    ["# a\n#* b\n# c", "1. a\n   - b\n1. c"],
    ["*** deep\ntext", "- deep  \n  text"],
    ["||A||B||\n|1|[x|https://x.test]|\n|2\nmore|{{a|b}}|", "| A | B |\n| --- | --- |\n| 1 | [x](https://x.test) |\n| 2 more | `a\\|b` |"],
    ["|1|2|", "|  |  |\n| --- | --- |\n| 1 | 2 |"],
    ["{code:java|title=X}\n *a* | [b|c]\n{code}\nafter", "```java\n *a* | [b|c]\n```\n\nafter"],
    ["{noformat}```{noformat}", "````\n```\n````"],
    ["||h1||h2||\n|a|b|c|\n|d|", "| h1 | h2 |  |\n| --- | --- | --- |\n| a | b | c |\n| d |"],
    ["{quote}\n|a|\n|b|c|\n{quote}", "> |  |  |\n> | --- | --- |\n> | a |\n> | b | c |"],
    ["one \\\\ two \\\\\nthree \\\\server", "one  \ntwo  \nthree \\\\server"],
    ["|a \\\\ b|", "|  |\n| --- |\n| a b |"],
    ["{code}never closed", "{code}never closed"],
    ["{quote}a\n\n* b\n{quote}\nc", "> a\n>\n> - b\n\nc"],
    ["bq. said", "> said"],
    ["{panel:title=Note}\nx\n{panel}", "**Note**\n\nx"],
  ])("converts %j", (source, expected) => {
    expect(wiki(source)).toBe(expected);
  });

  it("converts very long code", () => {
    expect(wiki(`{code}${"x\n".repeat(300_000)}{code}`)).toHaveLength(600_007);
  });

  it.each(["{code:a}", "{{", "{{{", "[", "[a|", "!", "!a.", "*a", "-a ", "+a ", "|", "{color", "https://", "{quote}", "* "])(
    "converts a flood of %j quickly",
    (part) => {
      const start = performance.now();
      wiki(part.repeat(100_000 / part.length));
      expect(performance.now() - start).toBeLessThan(1500);
    },
  );
});
