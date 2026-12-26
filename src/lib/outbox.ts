import type { NotificationEmail, WorkerDb } from "./db/worker";

/** What each side effect needs. `deleteFile` is null when storage is not configured. */
export interface Delivery {
  db: WorkerDb;
  sendEmail: (email: NotificationEmail) => Promise<void>;
  deleteFile: ((key: string) => Promise<void>) | null;
}
export interface Tally {
  done: number;
  failed: number;
}
const BATCH = 5;

/**
 * Works through a queue until it is empty, time runs out, or a whole batch fails, which means the
 * service itself is down. Claimed items that fail are retried later.
 */
async function drain<T extends { id: string }>(
  deadline: number,
  claim: (batch: number) => Promise<T[]>,
  handle: (item: T) => Promise<void>,
  finish: (id: string) => Promise<void>,
): Promise<Tally> {
  const tally: Tally = { done: 0, failed: 0 };
  while (Date.now() < deadline) {
    const items = await claim(BATCH);
    const results = await Promise.allSettled(items.map((item) => handle(item).then(() => finish(item.id))));
    const failed = results.filter(({ status }) => status === "rejected").length;
    tally.done += items.length - failed;
    tally.failed += failed;
    if (items.length < BATCH || failed === items.length) break;
  }
  return tally;
}

/** Sends waiting notification email and deletes files no longer attached to anything. */
export async function deliver(
  { db, sendEmail, deleteFile }: Delivery,
  budgetMs: number,
): Promise<{ emails: Tally; files: Tally }> {
  const deadline = Date.now() + budgetMs;
  const [emails, files] = await Promise.all([
    drain(deadline, db.claimEmails, sendEmail, db.finishEmail),
    deleteFile
      ? drain(deadline, db.claimDeletions, ({ object_key }) => deleteFile(object_key), db.finishDeletion)
      : { done: 0, failed: 0 },
  ]);
  return { emails, files };
}
