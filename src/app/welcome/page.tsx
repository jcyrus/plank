import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { saveNameAction } from "@/app/actions";
import { ActionForm, Field } from "@/components/common/form";
import { Gate } from "@/components/common/gate";
import { Input } from "@/components/ui/input";
import { getUser } from "@/lib/auth/session";
import { safePath } from "@/lib/safe-path";

export const metadata: Metadata = { title: "Your name" };

export default async function WelcomePage({ searchParams }: PageProps<"/welcome">) {
  const user = await getUser();
  if (!user) redirect("/login");
  const { next } = await searchParams;
  return (
    <Gate>
      <h1>What should people call you?</h1>
      <ActionForm action={saveNameAction.bind(null, safePath(typeof next === "string" ? next : null))} submit="Save name">
        <Field label="Your name" htmlFor="name" hint="Shown to people in your workspaces.">
          <Input id="name" name="name" autoComplete="name" required maxLength={100} defaultValue={user.name} autoFocus />
        </Field>
      </ActionForm>
    </Gate>
  );
}
