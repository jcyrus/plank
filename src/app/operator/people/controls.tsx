"use client";

import { useActionState, useState } from "react";
import { FormMessage } from "@/components/common/form";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { managePerson } from "./actions";

export function Controls({ id, email, operator, active }: { id: string; email: string; operator: boolean; active: boolean }) {
  const [state, action, pending] = useActionState(managePerson, {});
  const [confirm, setConfirm] = useState<"grant" | "revoke" | "signout" | null>(null);
  const role = operator ? "Revoke operator access" : "Grant operator access";
  return (
    <Sheet onOpenChange={() => setConfirm(null)}>
      <SheetTrigger render={<Button variant="outline" size="sm" className="w-20" aria-label={`Manage ${email}`} />}>Manage</SheetTrigger>
      <SheetContent className="overflow-y-auto max-sm:data-[side=right]:w-full">
        <SheetHeader>
          <SheetTitle>Manage account</SheetTitle>
          <SheetDescription className="pr-4 wrap-anywhere">{email}</SheetDescription>
        </SheetHeader>
        <div className="grid gap-5 px-5 pb-5">
          {confirm ? (
            <form action={form => { action(form); setConfirm(null); }} className="grid gap-4">
              <input type="hidden" name="person" value={id} />
              <input type="hidden" name="operation" value={confirm} />
              <h3 className="text-base font-semibold">{confirm === "signout" ? "End all browser sessions" : role}?</h3>
              <p>{confirm === "grant" ? "This person will be able to manage accounts, change workspace details and set AI limits."
                : confirm === "revoke" ? "This person will lose instance administration access and keep their workspace roles."
                : "This person will need to sign in again on each device."}</p>
              {confirm !== "signout" && <p>This also ends all their browser sessions.</p>}
              <Button type="submit" variant={confirm === "grant" ? "default" : "destructive"} disabled={pending}>
                {confirm === "signout" ? "End all sessions" : role}
              </Button>
              <Button type="button" variant="outline" onClick={() => setConfirm(null)}>Cancel</Button>
            </form>
          ) : (
            <>
              <section className="grid gap-3 border-t pt-5">
                <h3 className="font-semibold">Instance access</h3>
                <p>{operator ? "This person is an instance operator." : "This person has no operator privileges."}</p>
                <Button variant="outline" disabled={pending} onClick={() => setConfirm(operator ? "revoke" : "grant")}>{role}</Button>
              </section>
              <section className="grid gap-3 border-t pt-5">
                <h3 className="font-semibold">Browser sessions</h3>
                {active ? <Button variant="outline" disabled={pending} onClick={() => setConfirm("signout")}>End sessions</Button>
                  : <p className="text-muted-foreground">No active browser sessions.</p>}
              </section>
              <FormMessage state={state} />
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
