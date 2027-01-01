"use server";

import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import type { ActionState } from "@/lib/action";
import { requireUser } from "@/lib/auth/session";
import { withUser } from "@/lib/db/tenant";
import { sendMailLogged } from "@/lib/mail/send";
import { deleteObject, downloadUrl, storageEnabled, storedSize, uploadUrl } from "@/lib/storage";
import { isOperator } from "@/services/workspaces";

async function startCheck(kind: "mail" | "storage") {
  const user = await requireUser();
  return withUser(user.id, async db => {
    if (!(await isOperator(db))) notFound();
    const result = await db.execute<{ ok: boolean }>(sql`select app.start_operator_check(${kind}) as ok`);
    return result.rows[0]?.ok ? user : null;
  });
}

const busy = { error: "Wait a minute before repeating this check." };

export async function testMail(): Promise<ActionState> {
  const user = await startCheck("mail");
  if (!user) return busy;
  const text = "You requested this test from Plank’s instance setup. If you received it, email delivery to your account works.";
  const sent = await sendMailLogged("test", user.email, { subject: "Plank email test", text, html: `<p>${text}</p>` });
  return sent
    ? { success: "The provider accepted the message. Check your inbox and spam folder to confirm delivery." }
    : { error: "The provider did not confirm the send. Check the sender address, provider settings and server logs." };
}

export async function testStorage(): Promise<ActionState> {
  if (!(await startCheck("storage"))) return busy;
  if (!storageEnabled()) return { error: "File storage is off." };
  const key = `check/${randomUUID()}`;
  const body = "plank";
  const options = { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000) } as const;
  let stage = "upload";
  let passed = false;
  try {
    const upload = await fetch(await uploadUrl(key, body.length), {
      ...options, method: "PUT", body, headers: { "content-type": "application/octet-stream", "if-none-match": "*" },
    });
    if (!upload.ok) return { error: "Upload failed. Check the bucket address and write permissions." };
    stage = "size check";
    if (await storedSize(key) === body.length) {
      stage = "download";
      const download = await fetch(await downloadUrl(key, "check.txt"), options);
      passed = download.ok && await download.text() === body;
    }
  } catch {
    // Signed URLs and provider responses must stay out of errors and logs.
  }
  try {
    await deleteObject(key);
    if (await storedSize(key) !== null) throw new Error();
  } catch {
    return { error: `Could not confirm cleanup of ${key}. Check bucket permissions and remove the test file if present.` };
  }
  return passed
    ? { success: "Uploaded, read and deleted the test file." }
    : { error: `Storage check failed during ${stage}. Check the bucket address and permissions.` };
}
