import Link from "next/link";
import { Gate } from "@/components/common/gate";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <Gate>
      <h1>Page not found</h1>
      <p className="text-muted-foreground">It does not exist, or your account does not have access to it.</p>
      <Link href="/" className={buttonVariants({ variant: "outline", className: "justify-self-start" })}>
        Go to your workspaces
      </Link>
    </Gate>
  );
}
