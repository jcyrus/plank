import { ArrowRightIcon, ChartColumnIcon, ChevronRightIcon, FingerprintIcon, HardDriveIcon, KeyRoundIcon, MailIcon, PlusIcon, ShieldCheckIcon } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Meter } from "@/components/common/meter";
import { buttonVariants } from "@/components/ui/button";
import { getAuth } from "@/lib/auth/server";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { shortTokens } from "@/lib/usage-report";
import { loadLimits, monthlyTotals, monthName } from "@/services/ai-usage";
import { isOperator, listDestinations } from "@/services/workspaces";
import { WorkspaceList } from "./workspace-list";

export const metadata = { title: "Instance administration" };

const panel = "rounded-2xl border bg-card shadow-(--card-shadow)";
const more = "inline-flex min-h-9 items-center gap-1 rounded-lg text-[13px] font-medium text-primary-text hover:underline focus-visible:outline-2 pointer-coarse:min-h-11";

export default async function OperatorPage() {
  const user = await requireUser();
  const data = await withUser(user.id, async db => {
    if (!(await isOperator(db))) return null;
    return { spaces: await listDestinations(db, user.id), limits: await loadLimits(db), totals: await monthlyTotals(db) };
  });
  if (!data) notFound();
  const auth = await getAuth();
  const keys = await auth.api.listPasskeys({ headers: await headers() });
  const { SMTP_URL, GOOGLE_CLIENT_ID, S3_BUCKET, AI_PROVIDER } = env();
  const services = [
    [MailIcon, "Email delivery", SMTP_URL ? "SMTP" : "Resend", "bg-blue-600"],
    [HardDriveIcon, "File storage", S3_BUCKET ? "Configured" : "Off", "bg-slate-600"],
    [KeyRoundIcon, "Google sign-in", GOOGLE_CLIENT_ID ? "Configured" : "Off", "bg-teal-700"],
    [ChartColumnIcon, "AI chat", !AI_PROVIDER ? "Off" : data.limits ? "Configured" : "Set limits", "bg-indigo-600"],
  ] as const;
  const { spaces, limits, totals } = data;
  const month = monthName(new Date().toISOString().slice(0, 10));
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="grid min-w-0 grid-cols-1 gap-1.5">
          <h1>Instance administration</h1>
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <ShieldCheckIcon aria-hidden className="size-4 text-primary-text" />
            <span>Instance operator</span><span aria-hidden>·</span><span className="min-w-0 truncate">{user.name}</span>
          </p>
        </div>
        <Link href="/workspaces/new" className={buttonVariants()}><PlusIcon aria-hidden /> New workspace</Link>
      </header>
      <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:gap-7 lg:grid-cols-[minmax(0,1.6fr)_minmax(18rem,1fr)]">
        <div className="contents lg:grid lg:min-w-0 lg:grid-cols-1 lg:gap-7">
          <WorkspaceList spaces={spaces} />
          <section className="grid gap-2 max-lg:order-3">
            <div className="flex flex-wrap items-center justify-between gap-x-2">
              <h2>AI usage in {month}</h2>
              <Link className={more} href="/operator/ai">Usage and limits <ChevronRightIcon className="size-4" aria-hidden /></Link>
            </div>
            <div className={panel}>
              <div className="grid gap-3 p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">Chat tokens</span>
                  <span className="tabular-nums">
                    <strong>{shortTokens(totals.tokens)}</strong>
                    {limits && <span className="text-muted-foreground"> of {shortTokens(limits.instanceTokens)}</span>}
                  </span>
                </div>
                {limits ? <Meter percent={Math.min(100, Math.floor(totals.tokens / limits.instanceTokens * 100))} /> :
                  <p className="text-[13px] text-muted-foreground">{AI_PROVIDER ? "Set monthly limits to make chat available to workspaces." : "Connect an AI provider to enable chat."}</p>}
              </div>
              <dl className="grid grid-cols-2 divide-x border-t py-4 tabular-nums">
                <div className="px-5"><dt className="text-[13px] text-muted-foreground">Assistant requests</dt><dd className="mt-1 text-xl font-semibold">{totals.requests.toLocaleString("en")}</dd></div>
                <div className="px-5"><dt className="text-[13px] text-muted-foreground">Tasks created</dt><dd className="mt-1 text-xl font-semibold">{totals.cards.toLocaleString("en")}</dd></div>
              </dl>
            </div>
          </section>
        </div>
        <div className="contents lg:grid lg:min-w-0 lg:grid-cols-1 lg:gap-7">
          <section className="grid gap-2">
            <h2 className="flex min-h-9 items-center">Operator access</h2>
            <div className={panel + " grid justify-items-start gap-2 p-5"}>
              <FingerprintIcon className="mb-1 size-9 text-primary-text" strokeWidth={1.55} aria-hidden />
              <h3 className="text-base font-semibold tracking-tight">{keys.length ? "Passkey registered" : "Add a passkey"}</h3>
              <p className="text-muted-foreground">{keys.length ? "A passkey sign-in unlocks the directories and activity log for 10 minutes." : "Register a passkey, then use it to sign in and manage people and workspaces."}</p>
              <Link href="/security?from=operator" className={more}>Your sign-in methods <ArrowRightIcon aria-hidden className="size-4" /></Link>
            </div>
          </section>
          <section className="grid gap-2 max-lg:order-4">
            <h2 className="flex min-h-9 items-center">Server configuration</h2>
            <div className={panel}>
              <dl className="divide-y px-4">
                {services.map(([Icon, name, value, color]) => (
                  <div key={name} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <dt className="flex items-center gap-2.5"><span className={color + " grid size-6 place-items-center rounded-[6px] text-white"}><Icon className="size-4" aria-hidden /></span>{name}</dt>
                    <dd className="text-[13px] text-muted-foreground">{value}</dd>
                  </div>
                ))}
              </dl>
              <Link className={more + " w-full min-h-12 justify-between rounded-t-none border-t px-4 hover:bg-accent"} href="/operator/setup">
                Test email and storage <ChevronRightIcon className="size-4" aria-hidden />
              </Link>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
