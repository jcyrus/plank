import { describe, expect, it } from "vitest";
import { invitationEmail, signInCodeEmail } from "@/lib/mail/templates";
import { safePath } from "@/lib/safe-path";

describe("safePath", () => {
  it.each(["/invite/abc", "/w/acme/members?x=1"])("keeps %s", (path) => expect(safePath(path)).toBe(path));
  it.each(["//evil.test", "/\\evil.test", "/\t/evil.test", "https://evil.test", "javascript:alert(1)", "/..//evil.test", "", null])(
    "rejects %s",
    (path) => expect(safePath(path)).toBe("/"),
  );
});

describe("emails", () => {
  it("escapes names and keeps them out of headers", () => {
    const mail = invitationEmail({ workspace: "<b>A</b>\r\nBcc: x", inviter: "\"><img>", url: "https://p.test/invite/t" });
    expect(mail.html).not.toMatch(/<b>|<img>/);
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });
  it("puts the sign-in code only in the URL fragment", () => {
    const { text } = signInCodeEmail({ appUrl: "https://p.test", email: "a+b@x.test", code: "12345678" });
    expect(text).toContain("https://p.test/login#email=a%2Bb%40x.test&code=12345678");
  });
});
