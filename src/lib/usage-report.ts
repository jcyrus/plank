import type { UsageRow } from "@/services/ai-usage";

export interface UsageGroup {
  id: string;
  name: string;
  requests: number;
  failed: number;
  cards: number;
  input: number;
  output: number;
  /** What counts against a limit: used, and held for requests that never finished. */
  tokens: number;
}
export interface UsageReport {
  chat: UsageGroup;
  assistantCards: number;
  days: { day: string; tokens: number }[];
  workspaces: UsageGroup[];
  people: UsageGroup[];
  models: UsageGroup[];
  assistants: UsageGroup[];
}

function add(group: UsageGroup, row: UsageRow): void {
  group.requests += row.requests;
  group.failed += row.failed;
  group.cards += row.cards;
  group.input += row.input;
  group.output += row.output;
  group.tokens += row.input + row.output + row.reserved;
}
const empty = (id: string, name: string): UsageGroup => ({ id, name, requests: 0, failed: 0, cards: 0, input: 0, output: 0, tokens: 0 });

/** The biggest users first. */
function groupBy(rows: UsageRow[], keys: (row: UsageRow) => [id: string, name: string]): UsageGroup[] {
  const groups = new Map<string, UsageGroup>();
  for (const row of rows) {
    const [id, name] = keys(row);
    const group = groups.get(id) ?? empty(id, name);
    groups.set(id, group);
    add(group, row);
  }
  return [...groups.values()].sort((a, b) => b.tokens - a.tokens || b.requests - a.requests || a.name.localeCompare(b.name));
}

/** Adds up a month for the operator's page. Every day until today is there, used or not. */
export function summarise(rows: UsageRow[], today: string): UsageReport {
  const chat = rows.filter(({ source }) => source === "chat");
  const outside = rows.filter(({ source }) => source === "assistant");
  const total = empty("", "");
  for (const row of chat) add(total, row);
  const byDay = new Map(groupBy(chat, ({ day }) => [day, day]).map(({ id, tokens }) => [id, tokens]));
  return {
    chat: total,
    assistantCards: outside.reduce((sum, { cards }) => sum + cards, 0),
    days: Array.from({ length: Number(today.slice(8, 10)) }, (_, index) => {
      const day = today.slice(0, 8) + String(index + 1).padStart(2, "0");
      return { day, tokens: byDay.get(day) ?? 0 };
    }),
    workspaces: groupBy(chat, ({ workspaceId, workspace }) => [workspaceId, workspace]),
    people: groupBy(chat, ({ userId, person }) => [userId, person]),
    models: groupBy(chat, ({ label }) => [label, label]),
    assistants: groupBy(outside, ({ label }) => [label, label]),
  };
}

/** Such as 950, 12k or 1.64M. */
export function shortTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens);
  if (tokens < 999_500) return `${Math.round(tokens / 1000)}k`;
  return `${Number((tokens / 1_000_000).toFixed(2))}M`;
}

/** In US dollars, or null without prices. */
export function cost({ input, output }: Pick<UsageGroup, "input" | "output">, prices: { inputPrice: number | null; outputPrice: number | null } | null): string | null {
  if (!prices || prices.inputPrice === null || prices.outputPrice === null) return null;
  const dollars = (input * prices.inputPrice + output * prices.outputPrice) / 1_000_000;
  return dollars > 0 && dollars < 0.01 ? "under $0.01" : `$${dollars.toFixed(2)}`;
}

/** A round number at or above the highest value, for the top of the chart. */
export function chartTop(highest: number): number {
  if (highest <= 0) return 1000;
  const power = 10 ** Math.floor(Math.log10(highest));
  return [1, 2, 4, 5, 10].map((step) => step * power).find((top) => top >= highest)!;
}
