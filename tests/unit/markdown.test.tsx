import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "@/components/board/markdown";

const render = (children: string, id = "x") => renderToStaticMarkup(<Markdown id={id}>{children}</Markdown>);

describe("Markdown", () => {
  it.each([
    "[a](javascript:alert(1))",
    "[a](JaVaScRiPt:alert(1))",
    "[a](javascript&#58;alert(1))",
    "[a](data:text/html,<b>x</b>)",
    "[a](vbscript:x)",
    "[a][1]\n\n[1]: javascript:alert(1)",
    "![a](javascript:alert(1))",
  ])("drops the unsafe address in %s", (text) => {
    expect(render(text)).not.toMatch(/href=|src=/);
  });
  it("drops raw HTML", () => {
    const html = render("<script>x</script>\n\n<img src=x onerror=x>\n\nHi <b onclick=x>there</b> <style>*{}</style>");
    expect(html).not.toMatch(/<(script|img|b|style)|onerror|onclick/);
    expect(html).toContain("Hi");
  });
  it("links to images without loading them", () => {
    const html = render("![logo](https://example.com/p.png)");
    expect(html).not.toContain("<img");
    expect(html).toContain('href="https://example.com/p.png"');
  });
  it("opens web links safely in a new tab, and footnotes in place", () => {
    expect(render("[a](https://example.com)")).toContain('target="_blank" rel="noopener noreferrer nofollow"');
    const notes = render("Text[^1]\n\n[^1]: Note", "c1");
    expect(notes).toContain('href="#c1-fn-1"');
    expect(notes).toContain('id="c1-fn-1"');
    expect(notes).not.toContain("_blank");
  });
});
