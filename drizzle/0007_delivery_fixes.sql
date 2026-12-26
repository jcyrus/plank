-- A signed upload URL works for ten minutes, even after its row is gone. Delete the stored file only once
-- the URL has expired and a slow upload has had time to finish, or the file could come back unnoticed.
CREATE OR REPLACE FUNCTION app.queue_storage_deletion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.storage_deletions (workspace_id, object_key, due_at)
  VALUES (
    OLD.workspace_id,
    OLD.workspace_id || '/' || OLD.id,
    greatest(now(), OLD.created_at + CASE WHEN OLD.ready_at IS NULL THEN interval '1 day' ELSE interval '1 hour' END)
  );
  RETURN NULL;
END
$$;--> statement-breakpoint

-- Gives up by age, not by count, so a weekend without SMTP loses nothing. Waits at most a day between tries.
CREATE OR REPLACE FUNCTION app.claim_notification_emails(batch integer)
RETURNS TABLE (
  id uuid, email text, kind public.notification_kind, actor_name text,
  workspace_name text, workspace_slug text, board_key text, task_number integer, task_title text
)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  WITH due AS (
    SELECT n.id FROM public.notifications n
    WHERE n.emailed_at IS NULL AND n.read_at IS NULL AND n.email_due_at <= now()
      AND n.created_at > now() - interval '7 days'
    ORDER BY n.email_due_at LIMIT batch FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.notifications n
    SET email_attempts = n.email_attempts + 1,
        email_due_at = now() + least(interval '30 minutes' * power(4, least(n.email_attempts, 5)), interval '1 day')
    FROM due WHERE n.id = due.id
    RETURNING n.*
  )
  SELECT c.id, r.email, c.kind, coalesce(nullif(a.name, ''), 'Someone'), w.name, w.slug, b.key, t.number, t.title
  FROM claimed c
  JOIN public.users r ON r.id = c.recipient_id
  JOIN public.users a ON a.id = c.actor_id
  JOIN public.workspaces w ON w.id = c.workspace_id
  JOIN public.tasks t ON t.workspace_id = c.workspace_id AND t.id = c.task_id
  JOIN public.boards b ON b.workspace_id = t.workspace_id AND b.id = t.board_id
$$;
