import type { Pool } from "pg";
import type { NotificationKind } from "../roles";

export interface NotificationEmail {
  id: string;
  email: string;
  kind: NotificationKind;
  actor_name: string;
  workspace_name: string;
  workspace_slug: string;
  board_key: string;
  task_number: number;
  task_title: string;
}

/** Everything plank_worker can do. It has no table access, only these functions. */
export const createWorkerDb = (pool: Pool) => ({
  claimEmails: async (batch: number) =>
    (await pool.query<NotificationEmail>("select * from app.claim_notification_emails($1)", [batch])).rows,
  finishEmail: async (id: string) => void (await pool.query("select app.finish_notification_email($1)", [id])),
  claimDeletions: async (batch: number) =>
    (await pool.query<{ id: string; object_key: string }>("select * from app.claim_storage_deletions($1)", [batch])).rows,
  finishDeletion: async (id: string) => void (await pool.query("select app.finish_storage_deletion($1)", [id])),
  expireUploads: async () =>
    (await pool.query<{ expired: number }>("select app.expire_uploads() as expired")).rows[0]?.expired ?? 0,
  /** Forgets assistants that introduced themselves but were never approved, and their expired tokens. */
  expireAssistants: async () => void (await pool.query("select app.expire_assistants()")),
});
export type WorkerDb = ReturnType<typeof createWorkerDb>;
