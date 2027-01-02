import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { type aiSettings, workspaces } from "@/lib/db/schema";
import type { Tx, WorkspaceContext } from "@/lib/db/tenant";
import { UserError } from "./errors";
import { requireAdmin } from "./workspaces";

/*
 * What AI is used for, and the limits on it. The database enforces the limits and keeps counts only:
 * never what someone asked, or what came back.
 */

const tokens = z.coerce.number("Enter a number.").int("Use a whole number.").min(1, "Enter at least 1,000 tokens.").max(1_000_000_000, "Use a smaller number.");
const price = z
  .string()
  .trim()
  .transform((text) => (text ? Number(text) : null))
  .pipe(z.number("Enter a price such as 2.50.").min(0, "Prices cannot be negative.").max(100_000, "Use a smaller price.").nullable());

export const allowChatInput = z.object({ on: z.boolean() });
/** As typed in the form: limits in thousands of tokens, prices in dollars per million. */
export const limitsInput = z
  .object({
    instance: tokens,
    // A usual request holds 40 to 90 thousand while it runs.
    person: tokens.min(100, "Allow each person at least 100 thousand, or a long chat may not fit."),
    inputPrice: price,
    outputPrice: price,
  })
  .refine(({ instance, person }) => person <= instance, "One person's limit cannot be more than the whole instance's.")
  .refine(({ inputPrice, outputPrice }) => (inputPrice === null) === (outputPrice === null), "Enter both prices, or neither.");

export type AiLimits = Omit<typeof aiSettings.$inferSelect, "singleton">;

export interface Allowance {
  /** False until an operator sets the limits. */
  ready: boolean;
  /** How much of this month's allowance the person has used, up to 100. */
  percent: number;
  /** Everyone together has used what the instance allows. */
  instanceFull: boolean;
  chatCards: number;
  assistantCards: number;
}

export async function myAllowance(db: Tx): Promise<Allowance> {
  const { rows } = await db.execute<{
    ready: boolean;
    percent: number;
    instance_full: boolean;
    chat_cards: number;
    assistant_cards: number;
  }>(sql`select * from app.my_ai_allowance()`);
  const [mine] = rows;
  return {
    ready: mine?.ready ?? false,
    percent: mine?.percent ?? 0,
    instanceFull: mine?.instance_full ?? false,
    chatCards: mine?.chat_cards ?? 0,
    assistantCards: mine?.assistant_cards ?? 0,
  };
}

export async function chatAllowed({ db, workspace }: WorkspaceContext): Promise<boolean> {
  const [found] = await db.select({ on: workspaces.chatAllowed }).from(workspaces).where(eq(workspaces.id, workspace.id));
  return found?.on ?? false;
}

export async function allowChat(ctx: WorkspaceContext, { on }: z.infer<typeof allowChatInput>): Promise<void> {
  requireAdmin(ctx);
  // Turned on again later, it starts out reading board memory, names and titles.
  await ctx.db.update(workspaces).set({ chatAllowed: on, ...(!on && { chatReadsContent: false }) }).where(eq(workspaces.id, ctx.workspace.id));
}

/** Whether the chat may read descriptions, comments and the knowledgebase, as well as names and titles. */
export async function chatReadsContent({ db, workspace }: WorkspaceContext): Promise<boolean> {
  const [found] = await db.select({ on: workspaces.chatReadsContent }).from(workspaces).where(and(eq(workspaces.id, workspace.id), workspaces.chatAllowed));
  return found?.on ?? false;
}

export async function allowChatReading(ctx: WorkspaceContext, { on }: z.infer<typeof allowChatInput>): Promise<void> {
  requireAdmin(ctx);
  if (on && !(await chatAllowed(ctx))) throw new UserError("Allow chat in Plank first.");
  await ctx.db.update(workspaces).set({ chatReadsContent: on }).where(eq(workspaces.id, ctx.workspace.id));
}

/** When allowances start again: the first of next month, in UTC. */
export function resetDate(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (isoDate: string): string => LONG_MONTHS[Number(isoDate.slice(5, 7)) - 1]!;
export const resetText = (now?: Date): string => `1 ${monthName(resetDate(now))}`;

export interface Reservation {
  workspaceId: string;
  day: string;
  model: string;
  tokens: number;
}

/** Holds tokens before a request is sent, or explains why it cannot be. */
export async function reserveTokens({ db, workspace }: WorkspaceContext, model: string, amount: number): Promise<Reservation> {
  const { rows } = await db.execute<{ verdict: "ok" | "off" | "person" | "instance"; on_day: string }>(
    sql`select verdict, on_day::text from app.reserve_ai_tokens(${model}, ${amount})`,
  );
  const { verdict, on_day: day } = rows[0]!;
  if (verdict === "off") throw new UserError("Chat is turned off here.");
  if (verdict !== "ok") {
    const whose = verdict === "person" ? "your AI allowance" : "this Plank's AI allowance";
    throw new UserError(`There is not enough of ${whose} left this month for that. It starts again on ${resetText()}.`);
  }
  return { workspaceId: workspace.id, day, model, tokens: amount };
}

export async function settleTokens(db: Tx, held: Reservation, used: { input: number; output: number; failed: boolean }): Promise<void> {
  await db.execute(
    sql`select app.settle_ai_tokens(${held.workspaceId}, ${held.day}, ${held.model}, ${held.tokens}, ${used.input}, ${used.output}, ${used.failed})`,
  );
}

/** Counts a created task. `label` is the model, or an outside assistant's client ID. */
export async function countCard({ db }: WorkspaceContext, source: "chat" | "assistant", label: string): Promise<void> {
  await db.execute(sql`select app.count_ai_card(${source}, ${label})`);
}

// ---- For operators ----

export async function loadLimits(db: Tx): Promise<AiLimits | null> {
  const { rows } = await db.execute<{ instance_tokens: string; person_tokens: string; input_price: string | null; output_price: string | null }>(
    sql`select * from app.ai_limits()`,
  );
  const [row] = rows;
  if (!row) return null;
  const number = (text: string | null): number | null => (text === null ? null : Number(text));
  return {
    instanceTokens: Number(row.instance_tokens),
    personTokens: Number(row.person_tokens),
    inputPrice: number(row.input_price),
    outputPrice: number(row.output_price),
  };
}

export async function saveLimits(db: Tx, { instance, person, inputPrice, outputPrice }: z.infer<typeof limitsInput>): Promise<void> {
  await db.execute(sql`select app.set_ai_limits(${instance * 1000}, ${person * 1000}, ${inputPrice}, ${outputPrice})`);
}

export const limitsError = (error: unknown): unknown =>
  error instanceof Error && "code" in error && error.code === "42501"
    ? new UserError("Only the people who run this Plank instance can change its limits.")
    : error;

export interface UsageRow {
  workspaceId: string;
  workspace: string;
  userId: string;
  person: string;
  day: string;
  source: "chat" | "assistant";
  label: string;
  requests: number;
  failed: number;
  input: number;
  output: number;
  reserved: number;
  cards: number;
}

/** This month's use across the instance. Empty for anyone but an operator. */
export async function loadReport(db: Tx): Promise<UsageRow[]> {
  const { rows } = await db.execute<{
    workspace_id: string;
    workspace_name: string;
    user_id: string;
    user_name: string;
    day: string;
    source: "chat" | "assistant";
    label: string;
    requests: number;
    failed: number;
    input_tokens: string;
    output_tokens: string;
    reserved_tokens: string;
    cards: number;
  }>(sql`select *, day::text as day from app.ai_report()`);
  return rows.map((row) => ({
    workspaceId: row.workspace_id,
    workspace: row.workspace_name,
    userId: row.user_id,
    person: row.user_name || "Unnamed person",
    day: row.day,
    source: row.source,
    label: row.label,
    requests: row.requests,
    failed: row.failed,
    input: Number(row.input_tokens),
    output: Number(row.output_tokens),
    reserved: Number(row.reserved_tokens),
    cards: row.cards,
  }));
}

/** Overview totals without sending individual names or usage rows to the dashboard. */
export async function monthlyTotals(db: Tx) {
  const { rows } = await db.execute<{ tokens: string; requests: string; cards: string }>(sql`
    select sum(input_tokens + output_tokens + reserved_tokens) filter (where source = 'chat') as tokens,
      sum(requests) filter (where source = 'assistant') as requests, sum(cards) as cards
    from app.ai_report()
  `);
  const row = rows[0];
  return { tokens: Number(row?.tokens ?? 0), requests: Number(row?.requests ?? 0), cards: Number(row?.cards ?? 0) };
}
