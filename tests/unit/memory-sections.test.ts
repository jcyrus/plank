import { describe, expect, it } from "vitest";
import { memorySections, insertNote, hasNote } from "@/lib/memory-sections";

describe("memory sections", () => {
  it("preserves legacy notes and nested Markdown verbatim", () => {
    const source = "- **Stack:** Node\n  - Nested\n- **Rules:** Keep this\n\n## More\n\n~~~\n## Code\n~~~";
    const parts = memorySections(source);
    expect(parts.map((p) => p.title)).toEqual(["Stack", "Rules", "More"]);
    expect(parts.map((p) => p.raw).join("")).toBe(source);
  });
  it("adds only to the selected section and recognizes duplicate bullets", () => {
    const source = "## Workflow\n- Review\n\n## Stack\n- Node";
    expect(insertNote(source, "Test", 0)).toBe("## Workflow\n- Review\n- Test\n\n## Stack\n- Node");
    expect(hasNote(source, "* REVIEW")).toBe(true);
  });
});
