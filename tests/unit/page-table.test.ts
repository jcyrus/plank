import { describe, expect, it } from "vitest";
import { cellText, filterRows, HIDDEN_PERSON, readCell, readLink, sortRows, type TableColumn, type TableRow } from "@/lib/page-table";

const column = (id: string, type: TableColumn["type"], options: TableColumn["options"] = []): TableColumn => ({ id, name: id, type, options });
const sizes = [
  { id: "s", name: "Small" },
  { id: "l", name: "Large" },
];
const columns = [column("name", "text"), column("cost", "number"), column("size", "select", sizes), column("who", "person"), column("paid", "checkbox")];
const people = [{ id: "u1", name: "Ana" }];

describe("links", () => {
  it("accepts web and email addresses, and completes short ones", () => {
    expect(readLink("plank.dev/docs")).toBe("https://plank.dev/docs");
    expect(readLink("http://localhost:3000")).toBe("http://localhost:3000/");
    expect(readLink("example.com:8080/a")).toBe("https://example.com:8080/a");
    expect(readLink("me@example.com")).toBe("mailto:me@example.com");
    expect(readLink("mailto:me@example.com")).toBe("mailto:me@example.com");
  });
  it("refuses everything else", () => {
    for (const bad of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", " java\nscript:alert(1)", "data:text/html,x", "file:///etc/passwd", "vbscript:x", "https://bank.com@evil.test", "hello", "two words.com", "https://"])
      expect(readLink(bad), bad).toBeNull();
  });
});

describe("cells", () => {
  const read = (type: TableColumn["type"], input: unknown) => readCell({ type, options: sizes }, input);
  it("keeps what fits the column", () => {
    expect(read("text", "  two\nlines ")).toEqual({ value: "two lines" });
    expect(read("number", " -1.50 ")).toEqual({ value: -1.5 });
    expect(read("number", "0")).toEqual({ value: 0 });
    expect(read("number", "-0")).toEqual({ value: 0 });
    expect(read("date", "2028-02-29")).toEqual({ value: "2028-02-29" });
    expect(read("checkbox", true)).toEqual({ value: true });
    expect(read("select", "l")).toEqual({ value: "l" });
  });
  it("empties the cell for nothing", () => {
    for (const type of ["text", "number", "date", "checkbox", "select", "person", "link"] as const) {
      expect(read(type, null)).toEqual({ value: null });
      expect(read(type, "  ")).toEqual({ value: null });
    }
    expect(read("checkbox", false)).toEqual({ value: null });
  });
  it("refuses what does not", () => {
    for (const [type, input] of [
      ["text", 5],
      ["text", "x".repeat(2001)],
      ["number", "1,5"],
      ["number", "0x10"],
      ["number", "Infinity"],
      ["number", "12345678901234567890"],
      ["number", true],
      ["date", "2027-02-29"],
      ["date", "1 Jan 2027"],
      ["checkbox", "yes"],
      ["select", "xl"],
      ["link", "javascript:alert(1)"],
    ] as const)
      expect(read(type, input), `${type} ${String(input).slice(0, 20)}`).toHaveProperty("error", expect.any(String));
  });
  it("reads as people would say it", () => {
    expect(cellText(columns[2]!, "l", people)).toBe("Large");
    expect(cellText(columns[3]!, "u1", people)).toBe("Ana");
    expect(cellText(columns[3]!, "gone", people)).toBe("Someone who left");
    expect(cellText(columns[3]!, HIDDEN_PERSON, people)).toBe("Someone");
    expect(cellText(column("d", "date"), "2027-01-05", people)).toBe("5 Jan 2027");
    expect(cellText(column("l", "link"), "https://plank.dev/", people)).toBe("plank.dev");
  });
});

describe("rows", () => {
  const rows: TableRow[] = [
    { id: "1", cells: { name: "item 10", cost: 9, size: "l" } },
    { id: "2", cells: { name: "item 9", cost: 10, size: "s", who: "u1", paid: true } },
    { id: "3", cells: {} },
  ];
  const ids = (list: { id: string }[]) => list.map(({ id }) => id).join("");
  it("sort by value, with empty cells last either way", () => {
    const by = (columnId: string, descending = false) => ids(sortRows(rows, { columnId, descending }, columns, people));
    expect(by("name")).toBe("213");
    expect(by("name", true)).toBe("123");
    expect(by("cost")).toBe("123");
    expect(by("cost", true)).toBe("213");
    // In the order the choices are offered, not by name.
    expect(by("size")).toBe("213");
    expect(by("paid")).toBe("213");
    expect(by("deleted")).toBe("123");
    expect(ids(sortRows(rows, null, columns, people))).toBe("123");
  });
  it("are found by what they show", () => {
    const find = (text: string) => ids(filterRows(rows, text, columns, people));
    expect(find("")).toBe("123");
    expect(find("ITEM")).toBe("12");
    expect(find("small ana")).toBe("2");
    expect(find("u1")).toBe("");
    expect(find("yes")).toBe("");
  });
});
