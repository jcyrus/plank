"use client";

import { useActionState, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { ActionState } from "@/lib/action";

export type FormAction = (state: ActionState, form: FormData) => Promise<ActionState>;

export function SubmitButton({ children, disabled, ...props }: ComponentProps<typeof Button>) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || disabled} {...props}>
      {children}
    </Button>
  );
}

export function FormMessage({ state }: { state: ActionState }) {
  return (
    <div aria-live="polite" className="empty:hidden">
      {state.error && <p className="text-destructive">{state.error}</p>}
      {state.success && <p className="text-muted-foreground">{state.success}</p>}
    </div>
  );
}

export function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function ActionForm({
  action,
  submit,
  children,
}: {
  action: FormAction;
  submit: string;
  children: ReactNode;
}) {
  const [state, dispatch] = useActionState(action, {});
  return (
    <form action={dispatch} className="grid gap-4">
      {children}
      <FormMessage state={state} />
      <SubmitButton className="justify-self-start">{submit}</SubmitButton>
    </form>
  );
}
