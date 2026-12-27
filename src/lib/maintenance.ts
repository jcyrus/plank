import "server-only";
import { after } from "next/server";
import { databaseReady, workerPool } from "./db/pool";
import { createWorkerDb, type WorkerDb } from "./db/worker";
import { env } from "./env";
import { sendMail } from "./mail/send";
import { notificationEmail } from "./mail/templates";
import { deliver, type Delivery, type Tally } from "./outbox";
import { deleteObject, storageEnabled } from "./storage";

async function delivery(): Promise<Delivery & { db: WorkerDb }> {
  await databaseReady();
  return {
    db: createWorkerDb(workerPool()),
    sendEmail: (emails) => sendMail(emails[0]!.email, notificationEmail(env().APP_URL, emails)),
    deleteFile: storageEnabled() ? deleteObject : null,
  };
}

function report({ emails, files }: { emails: Tally; files: Tally }): void {
  if (emails.failed) console.error(`${emails.failed} notification email(s) not sent; will retry. Check the email settings.`);
  if (files.failed) console.error(`${files.failed} stored file(s) not deleted; will retry. Check the S3 settings.`);
}

/** Runs once the response is on its way. A failure here never affects the change itself. */
export function deliverSoon(): void {
  after(async () => {
    try {
      report(await deliver(await delivery(), 20_000));
    } catch (error) {
      console.error("Could not run deliveries:", error instanceof Error ? error.message : "unknown error");
    }
  });
}

/** The daily pass: clears abandoned uploads, then retries whatever is left. */
export async function runMaintenance(): Promise<{ expiredUploads: number; emails: Tally; files: Tally }> {
  const current = await delivery();
  const expiredUploads = await current.db.expireUploads();
  await current.db.expireAssistants();
  const result = await deliver(current, 45_000);
  report(result);
  return { expiredUploads, ...result };
}
