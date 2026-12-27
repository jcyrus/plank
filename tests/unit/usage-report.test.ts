import { describe, expect, it } from "vitest";
import { chartTop, cost, shortTokens, summarise } from "@/lib/usage-report";
import { limitsInput, resetText, type UsageRow } from "@/services/ai-usage";

const row = (changes: Partial<UsageRow>): UsageRow => ({
  workspaceId: "w1",
  workspace: "Alpha",
  userId: "u1",
  person: "Ada",
  day: "2026-12-02",
  source: "chat",
  label: "m1",
  requests: 1,
  failed: 0,
  input: 100,
  output: 10,
  reserved: 0,
  cards: 1,
  ...changes,
});

describe("the usage report", () => {
  it("adds up chat apart from outside assistants, and fills in quiet days", () => {
    const report = summarise(
      [row({}), row({ userId: "u2", day: "2026-12-03", reserved: 500, failed: 1 }), row({ source: "assistant", label: "Claude", input: 0, output: 0, cards: 4 })],
      "2026-12-04",
    );
    expect(report.chat).toMatchObject({ requests: 2, failed: 1, cards: 2, input: 200, output: 20, tokens: 720 });
    expect(report.assistantCards).toBe(4);
    expect(report.days.map(({ tokens }) => tokens)).toEqual([0, 110, 610, 0]);
    // Two people with the same name stay apart, the biggest user first.
    expect(report.people.map(({ id, name }) => [id, name])).toEqual([["u2", "Ada"], ["u1", "Ada"]]);
    expect(report.assistants).toMatchObject([{ name: "Claude", requests: 1, cards: 4 }]);
  });

  it("shows readable figures", () => {
    expect([0, 999, 1500, 999_600, 1_640_000].map(shortTokens)).toEqual(["0", "999", "2k", "1M", "1.64M"]);
    expect([0, 7, 1000, 10_800, 43_000].map(chartTop)).toEqual([1000, 10, 1000, 20_000, 50_000]);
    const prices = { inputPrice: 2.5, outputPrice: 10 };
    expect(cost({ input: 1_000_000, output: 100_000 }, prices)).toBe("$3.50");
    expect(cost({ input: 100, output: 0 }, prices)).toBe("under $0.01");
    expect(cost({ input: 1, output: 1 }, { inputPrice: null, outputPrice: null })).toBeNull();
    expect(resetText(new Date("2026-12-31T23:59:59Z"))).toBe("1 January");
  });

  it("checks limits as typed", () => {
    const typed = { instance: "2000", person: "500", inputPrice: "", outputPrice: "" };
    expect(limitsInput.parse(typed)).toEqual({ instance: 2000, person: 500, inputPrice: null, outputPrice: null });
    for (const wrong of [{ person: "3000" }, { person: "" }, { instance: "many" }, { inputPrice: "2" }, { inputPrice: "x", outputPrice: "1" }]) {
      expect(limitsInput.safeParse({ ...typed, ...wrong }).success, JSON.stringify(wrong)).toBe(false);
    }
  });
});
