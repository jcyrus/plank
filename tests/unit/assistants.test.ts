import { describe, expect, it } from "vitest";
import { assistantName, returnsTo } from "@/lib/auth/assistants";

describe("what is shown about an assistant", () => {
  it("names the site people return to, whatever the address contains", () => {
    expect(returnsTo("https://claude.ai/api/callback")).toBe("claude.ai");
    expect(returnsTo("https://claude.ai@evil.test:8443/callback")).toBe("evil.test:8443");
    for (const local of ["http://localhost:1/cb", "http://127.0.0.1/cb", "http://[::1]:5/cb", "cursor://callback"]) {
      expect(returnsTo(local)).toBe("an app on your computer");
    }
    expect(returnsTo("not an address")).toBe("an unknown address");
  });

  it("removes hidden characters from names and shortens them", () => {
    expect(assistantName("Cl\u202Eaude\n")).toBe("Claude");
    expect(assistantName("x".repeat(500))).toHaveLength(60);
    expect(assistantName("\u200B")).toBe("Unnamed assistant");
    expect(assistantName(null)).toBe("Unnamed assistant");
  });
});
