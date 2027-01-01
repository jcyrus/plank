import { FingerprintIcon, HardDriveIcon, MailIcon, PanelsTopLeftIcon } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/common/form";
import { buttonVariants } from "@/components/ui/button";
import { getAuth } from "@/lib/auth/server";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { storageEnabled } from "@/lib/storage";
import { isOperator, listWorkspaces } from "@/services/workspaces";
import { testMail, testStorage } from "./actions";

export const metadata = { title: "Instance setup" };

export default async function SetupPage() {
  const user = await requireUser();
  const spaces = await withUser(user.id, async db => await isOperator(db) ? listWorkspaces(db, user.id) : null);
  if (!spaces) notFound();
  const auth = await getAuth();
  const keys = await auth.api.listPasskeys({ headers: await headers() });
  const step = "grid items-center gap-4 p-5 lg:grid-cols-[minmax(0,1fr)_12rem] lg:gap-8 [&_p]:text-muted-foreground [&_p]:wrap-anywhere [&_h2]:mb-1.5 [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_svg]:size-5 [&_svg]:text-primary-text";
  return (
    <>
      <header className="grid gap-2">
        <h1>Setup and diagnostics</h1>
        <p className="wrap-anywhere text-muted-foreground">{env().APP_URL}</p>
      </header>
      <ol className="divide-y rounded-2xl border bg-card shadow-(--card-shadow)">
        <li className={step}>
          <div>
            <h2><FingerprintIcon aria-hidden />Secure your account</h2>
            <p>{keys.length ? "Passkey registered. Sign in with it to manage accounts and workspaces." :
              "Add a passkey to unlock account management, workspace settings and activity."}</p>
          </div>
          <Link href="/security?from=setup" className={buttonVariants({ variant: "outline", className: "w-fit" })}>
            {keys.length ? "Manage sign-in methods" : "Add a passkey"}
          </Link>
        </li>
        <li className={step}>
          <div>
            <h2><MailIcon aria-hidden />Email delivery</h2>
            <p>Send a test through {env().SMTP_URL ? "SMTP" : "Resend"} to {user.email} before inviting anyone.</p>
          </div>
          <ActionForm action={testMail} submit="Send test email">{null}</ActionForm>
        </li>
        <li className={step}>
          <div>
            <h2><HardDriveIcon aria-hidden />File storage</h2>
            <p>{storageEnabled() ? "Upload, read and delete a five-byte test file on the server. Browser permissions need a separate check." :
              "Attachments are off. Configure S3 on the server to enable them."}</p>
          </div>
          {storageEnabled() && <ActionForm action={testStorage} submit="Test storage">{null}</ActionForm>}
        </li>
        <li className={step}>
          <div>
            <h2><PanelsTopLeftIcon aria-hidden />{spaces.length ? "Invite your team" : "Create a workspace"}</h2>
            <p>Open Members inside a workspace to invite teammates and choose their roles.</p>
          </div>
          <Link href={spaces.length ? "/operator" : "/workspaces/new"} className={buttonVariants({ className: "w-fit" })}>
            {spaces.length ? "View your workspaces" : "Create workspace"}
          </Link>
        </li>
      </ol>
    </>
  );
}
