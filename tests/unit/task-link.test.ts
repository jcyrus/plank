import { describe, expect, it } from "vitest";
import { linkText, taskPath } from "@/lib/task-link";

describe("task links", () => {
  it("name only the task", () => {
    expect(taskPath("acme", "WEB", 42)).toBe("/w/acme/b/WEB?task=WEB-42");
    expect(taskPath("acme", "WEB", 42, { full: true })).toBe("/w/acme/b/WEB?task=WEB-42&full=1");
  });
  it("carry the title, which is escaped only as HTML", () => {
    const title = `<img src=x onerror="alert('1')"> & co`;
    const { plain, html } = linkText("WEB-42", title, "https://p.test/?a=1&b=2");
    expect(plain).toBe(`WEB-42 ${title}\nhttps://p.test/?a=1&b=2`);
    expect(html).toBe(
      '<a href="https://p.test/?a=1&amp;b=2">WEB-42 &lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt; &amp; co</a>',
    );
  });
});
