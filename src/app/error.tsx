"use client";

import { Gate } from "@/components/common/gate";
import { Button } from "@/components/ui/button";

export default function ErrorPage() {
  return (
    <Gate>
      <h1>Plank could not load this page</h1>
      <p className="text-muted-foreground">Your data is safe. Reload to try again.</p>
      <Button className="justify-self-start" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </Gate>
  );
}
