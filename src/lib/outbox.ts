import type { NotificationEmail, WorkerDb } from "./db/worker";

/** What each side effect needs. `deleteFile` is null when storage is not configured. */
export interface Delivery {
  db: WorkerDb;
  /** Gets several at once only if one person assigned them all to another. */
  sendEmail: (emails: NotificationEmail[]) => Promise<void>;
  deleteFile: ((key: string) => Promise<void>) | null;
}
export interface Tally {
  done: number;
  failed: number;
}
const AT_ONCE = 5;
/** More than are sent at once, so that tasks assigned together are claimed, and emailed, together. */
const EMAIL_BATCH = 50;

/** Assigning many tasks sends one email, not one for each: providers limit how many go out in a day. */
function together(emails: NotificationEmail[]): NotificationEmail[][] {
  const groups = Map.groupBy(emails, ({ id, kind, email, actor_name, workspace_slug, board_key }) =>
    kind === "assigned" ? JSON.stringify([email, actor_name, workspace_slug, board_key]) : id,
  );
  return [...groups.values()];
}

/**
 * Works through a queue until it is empty, time runs out, or everything sent at once fails, which means
 * the service itself is down. Claimed items that fail, or are not reached, are retried later.
 */
async function drain<T extends { id: string }>(
  deadline: number,
  batch: number,
  claim: (batch: number) => Promise<T[]>,
  group: (items: T[]) => T[][],
  handle: (items: T[]) => Promise<void>,
  finish: (id: string) => Promise<void>,
): Promise<Tally> {
  const tally: Tally = { done: 0, failed: 0 };
  while (Date.now() < deadline) {
    const items = await claim(batch);
    const groups = group(items);
    for (let start = 0; start < groups.length && Date.now() < deadline; start += AT_ONCE) {
      const now = groups.slice(start, start + AT_ONCE);
      const results = await Promise.allSettled(
        now.map(async (one) => {
          await handle(one);
          for (const { id } of one) await finish(id);
        }),
      );
      results.forEach(({ status }, index) => {
        tally[status === "fulfilled" ? "done" : "failed"] += now[index]!.length;
      });
      if (results.every(({ status }) => status === "rejected")) return tally;
    }
    if (items.length < batch) break;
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
    drain(deadline, EMAIL_BATCH, db.claimEmails, together, sendEmail, db.finishEmail),
    deleteFile
      ? drain(
          deadline,
          AT_ONCE,
          db.claimDeletions,
          (files) => files.map((file) => [file]),
          async ([file]) => deleteFile(file!.object_key),
          db.finishDeletion,
        )
      : { done: 0, failed: 0 },
  ]);
  return { emails, files };
}
