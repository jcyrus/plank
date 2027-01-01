import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { env } from "@/lib/env";
import { isOperator } from "@/services/workspaces";
import { Navigation } from "./navigation";

export default async function OperatorLayout({ children }: LayoutProps<"/operator">) {
  // Protect the navigation too. Each page and action checks its own data separately.
  const user = await requireUser();
  if (!(await withUser(user.id, isOperator))) notFound();
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[14.75rem_minmax(0,1fr)]">
      <a href="#operator-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-card focus:p-3">
        Skip to content
      </a>
      <Navigation name={user.name} email={user.email} host={new URL(env().APP_URL).host} />
      <main id="operator-content" tabIndex={-1} className="mx-auto grid w-full grid-cols-1 max-w-[68rem] min-w-0 content-start gap-6 px-4 py-6 outline-none sm:px-7 md:py-10 lg:px-10 xl:px-12 [&_h1]:text-[clamp(1.45rem,2.3vw,1.875rem)] [&_h2]:text-[15px] [&_header]:mb-1">
        {children}
      </main>
    </div>
  );
}
