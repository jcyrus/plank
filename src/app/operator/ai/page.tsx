import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ActionForm, Field } from "@/components/common/form";
import { Meter } from "@/components/common/meter";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { aiService, chatModel } from "@/lib/ai";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { cost, shortTokens, summarise } from "@/lib/usage-report";
import { type AiLimits, loadLimits, loadReport, monthName, resetText } from "@/services/ai-usage";
import { isOperator } from "@/services/workspaces";
import { saveLimitsAction } from "./actions";
import { DailyChart } from "./daily-chart";

export const metadata: Metadata = { title: "AI usage and limits · Plank" };

export default async function OperatorAiPage() {
  const user = await requireUser();
  const data = await withUser(user.id, async (db) => ((await isOperator(db)) ? { limits: await loadLimits(db), rows: await loadReport(db) } : null));
  if (!data) notFound();
  const { limits, rows } = data;
  const today = new Date().toISOString().slice(0, 10);
  const report = summarise(rows, today);
  const { chat } = report;
  const share = (tokens: number, limit?: number): number => (limit ? Math.min(100, Math.floor((tokens / limit) * 100)) : 0);
  const spent = cost(chat, limits);
  const service = aiService();
  return (
    <>
      <header className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1>AI usage and limits</h1>
          <a className={buttonVariants({ variant: "outline" })} href="#limits">Edit limits</a>
        </div>
        <p className="text-muted-foreground">
          {monthName(today)} {today.slice(0, 4)} · UTC. Limits reset on {resetText()}.
        </p>
      </header>

      {!service && (
        <Card title="Chat is not set up">
          <p className="text-muted-foreground">
            Set <code className="font-mono text-[12.5px]">AI_PROVIDER</code>, <code className="font-mono text-[12.5px]">AI_API_KEY</code> and{" "}
            <code className="font-mono text-[12.5px]">AI_MODEL</code> on the server to offer chat. People can connect their own assistants without it.
          </p>
        </Card>
      )}
      {service && !limits && (
        <Card title="Set the limits to start">
          <p className="text-muted-foreground">Chat stays off until you set both limits below. Then each workspace&apos;s admin can turn it on.</p>
        </Card>
      )}

      <dl className="grid overflow-hidden rounded-2xl border border-border/80 bg-card shadow-(--card-shadow) max-lg:divide-y lg:grid-cols-[1.5fr_1fr_1fr_1fr] lg:divide-x">
        <Stat name="Tokens used" value={shortTokens(chat.tokens)} suffix={limits ? `of ${shortTokens(limits.instanceTokens)}` : undefined}>
          {limits && (
            <>
              <Meter percent={share(chat.tokens, limits.instanceTokens)} className="my-1 h-2" />
              {share(chat.tokens, limits.instanceTokens)}% of the monthly limit
            </>
          )}
        </Stat>
        <Stat name="Estimated cost" value={spent ?? "Not set"}>
          {spent ? "From the prices you entered" : "Add prices to see this"}
        </Stat>
        <Stat name="Tasks created" value={String(chat.cards + report.assistantCards)}>
          {chat.cards} from chat, {report.assistantCards} by assistants
        </Stat>
        <Stat name="Failed chats" value={String(chat.failed)}>
          of {chat.requests} {chat.requests === 1 ? "request" : "requests"}
        </Stat>
      </dl>

      {chat.requests > 0 && <DailyChart days={report.days} />}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Table
          title="Chat by workspace"
          head={["Workspace", "Tasks", "Tokens", ...(spent ? ["Cost"] : [])]}
          rows={report.workspaces.map((group) => [group.name, group.cards, shortTokens(group.tokens), ...(spent ? [cost(group, limits)] : [])])}
        />
        <Table
          title="Outside assistants"
          head={["Assistant", "Requests", "Tasks"]}
          rows={report.assistants.map(({ name, requests, cards }) => [name, requests, cards])}
        />
      </div>
      <Table
        title="Chat by person"
        head={["Person", "Tasks", "Tokens", ...(limits ? ["Of their limit"] : [])]}
        rows={report.people.map(({ name, cards, tokens }) => [name, cards, shortTokens(tokens), ...(limits ? [`${share(tokens, limits.personTokens)}%`] : [])])}
      />
      {report.models.length > 1 && (
        <Table title="Chat by model" head={["Model", "Requests", "Tokens"]} rows={report.models.map(({ name, requests, tokens }) => [name, requests, shortTokens(tokens)])} />
      )}

      <Card title="Limits and prices" id="limits">
        <p className="text-[13px] text-muted-foreground">
          {service
            ? `Chat uses ${chatModel()?.name} from ${service}. The model and its key are set on the server, not here.`
            : "The model and its key are set on the server, not here."}
        </p>
        <LimitsForm limits={limits} />
      </Card>
      <p className="text-[13px] text-muted-foreground">
        You see names and totals here, never tasks or chats. Outside assistants run on each person&apos;s own plan, so Plank cannot see their
        tokens or cost. A chat that is cut off keeps its full reservation, as its real use is unknown.
      </p>
    </>
  );
}

function Card({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="grid scroll-mt-20 gap-3 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Stat({ name, value, suffix, children }: { name: string; value: string; suffix?: string; children?: ReactNode }) {
  return (
    <div className="grid content-start gap-1 px-5 py-4 tabular-nums">
      <dt className="text-[13px] text-muted-foreground">{name}</dt>
      <dd className="text-2xl leading-tight font-semibold tracking-[-0.02em]">
        {value} {suffix && <span className="text-sm font-normal tracking-normal text-muted-foreground">{suffix}</span>}
      </dd>
      <dd className="text-[12.5px] text-muted-foreground">{children}</dd>
    </div>
  );
}

function Table({ title, head, rows }: { title: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <section className="grid gap-2 rounded-2xl border border-border/80 bg-card p-5 shadow-(--card-shadow)">
      <h2>{title}</h2>
      {rows.length ? (
        <div className="plank-scroll overflow-x-auto">
          <table aria-label={title} className="w-full tabular-nums [&_:is(td,th):not(:first-child)]:text-right">
            <thead className="text-left text-[12px] text-muted-foreground">
              <tr>
                {head.map((name) => (
                  <th key={name} scope="col" className="py-1.5 pl-3 font-medium first:pl-0">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 border-t border-border/60">
              {rows.map((cells, row) => (
                <tr key={row}>
                  {cells.map((cell, index) => (
                    <td key={index} className="py-2 pl-3 wrap-anywhere first:pl-0">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-muted-foreground">Nothing this month.</p>
      )}
    </section>
  );
}

function LimitsForm({ limits }: { limits: AiLimits | null }) {
  return (
    <ActionForm action={saveLimitsAction} submit="Save limits">
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="Whole instance, in thousand tokens a month" htmlFor="instance">
          <Input id="instance" name="instance" inputMode="numeric" required defaultValue={limits ? limits.instanceTokens / 1000 : ""} />
        </Field>
        <Field label="Each person, in thousand tokens a month" htmlFor="person" hint="Across all their workspaces. At least 100. A request holds about 40 while it runs, so chat can stop shortly before 100% is used.">
          <Input id="person" name="person" inputMode="numeric" required defaultValue={limits ? limits.personTokens / 1000 : ""} />
        </Field>
        <Field label="Input price, in $ per million tokens" htmlFor="inputPrice" hint="Optional. Prices are only used for the estimate.">
          <Input id="inputPrice" name="inputPrice" inputMode="decimal" defaultValue={limits?.inputPrice ?? ""} />
        </Field>
        <Field label="Output price, in $ per million tokens" htmlFor="outputPrice">
          <Input id="outputPrice" name="outputPrice" inputMode="decimal" defaultValue={limits?.outputPrice ?? ""} />
        </Field>
      </div>
    </ActionForm>
  );
}
