import Link from "next/link";
import { headers } from "next/headers";
import { Gate } from "@/components/common/gate";
import { getAuth } from "@/lib/auth/server";
import { requireUser } from "@/lib/auth/session";
import { Methods } from "./methods";

export const metadata = { title: "Sign-in methods" };

export default async function SecurityPage() {
  const user = await requireUser();
  const auth = await getAuth();
  const request = { headers: await headers() };
  const [accounts, keys] = await Promise.all([auth.api.listUserAccounts(request), auth.api.listPasskeys(request)]);
  return (
    <Gate>
      <h1>Sign-in methods</h1>
      <p className="break-all text-muted-foreground">{user.email}</p>
      <Methods hasPassword={accounts.some(account => account.providerId === "credential")}
        passkeys={keys.map(({ id, name, createdAt }) => ({ id, name: name || `Passkey added ${createdAt.toISOString().slice(0, 10)}` }))} />
      <Link href="/" className="text-primary">Back to Plank</Link>
    </Gate>
  );
}
