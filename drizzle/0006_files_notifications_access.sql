-- ---- Attachments ----

GRANT SELECT, DELETE ON public.attachments TO plank_app;--> statement-breakpoint
GRANT INSERT (workspace_id, task_id, uploaded_by, name, size) ON public.attachments TO plank_app;--> statement-breakpoint
GRANT UPDATE (ready_at) ON public.attachments TO plank_app;--> statement-breakpoint

CREATE POLICY attachments_select ON public.attachments FOR SELECT TO plank_app
  USING (
    workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL
    AND (ready_at IS NOT NULL OR uploaded_by = (SELECT app.user_id()))
  );--> statement-breakpoint
CREATE POLICY attachments_insert ON public.attachments FOR INSERT TO plank_app
  WITH CHECK (
    workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()) AND uploaded_by = (SELECT app.user_id())
  );--> statement-breakpoint
CREATE POLICY attachments_update ON public.attachments FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()) AND uploaded_by = (SELECT app.user_id()))
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()) AND uploaded_by = (SELECT app.user_id()));--> statement-breakpoint
CREATE POLICY attachments_delete ON public.attachments FOR DELETE TO plank_app
  USING (
    workspace_id = (SELECT app.workspace_id())
    AND ((SELECT app.active_role()) = 'admin' OR ((SELECT app.can_edit()) AND uploaded_by = (SELECT app.user_id())))
  );--> statement-breakpoint

-- Queues the stored object for deletion, including when a task, board or workspace takes its files with it.
CREATE FUNCTION app.queue_storage_deletion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.storage_deletions (workspace_id, object_key, due_at)
  VALUES (
    OLD.workspace_id,
    OLD.workspace_id || '/' || OLD.id,
    -- An upload already under way could still land after the row has gone, so wait it out.
    CASE WHEN OLD.ready_at IS NULL THEN greatest(now(), OLD.created_at + interval '1 day') ELSE now() END
  );
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER attachments_deleted AFTER DELETE ON public.attachments
FOR EACH ROW EXECUTE FUNCTION app.queue_storage_deletion();--> statement-breakpoint

-- plank_app has no grants here either; the policy records that this is deliberate.
CREATE POLICY storage_deletions_none ON public.storage_deletions TO plank_app USING (false);--> statement-breakpoint

-- ---- Notifications: people see and mark read only their own ----

GRANT SELECT (id, workspace_id, recipient_id, actor_id, kind, task_id, comment_id, created_at, read_at)
  ON public.notifications TO plank_app;--> statement-breakpoint
GRANT INSERT (workspace_id, recipient_id, actor_id, kind, task_id, comment_id) ON public.notifications TO plank_app;--> statement-breakpoint
GRANT UPDATE (read_at) ON public.notifications TO plank_app;--> statement-breakpoint

CREATE POLICY notifications_select ON public.notifications FOR SELECT TO plank_app
  USING (
    workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL
    AND recipient_id = (SELECT app.user_id())
  );--> statement-breakpoint
CREATE POLICY notifications_update ON public.notifications FOR UPDATE TO plank_app
  USING (
    workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL
    AND recipient_id = (SELECT app.user_id())
  )
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND recipient_id = (SELECT app.user_id()));--> statement-breakpoint
-- Mentions only. Assignments come from the trigger below.
CREATE POLICY notifications_insert ON public.notifications FOR INSERT TO plank_app
  WITH CHECK (
    workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit())
    AND actor_id = (SELECT app.user_id()) AND kind = 'mentioned'
  );--> statement-breakpoint

CREATE FUNCTION app.notify_assignee() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.notifications (workspace_id, recipient_id, actor_id, kind, task_id)
  SELECT NEW.workspace_id, NEW.assignee_id, app.user_id(), 'assigned', NEW.id
  -- Toggling an assignee back and forth should not pile up.
  WHERE NOT EXISTS (
    SELECT 1 FROM public.notifications n
    WHERE n.workspace_id = NEW.workspace_id AND n.task_id = NEW.id AND n.recipient_id = NEW.assignee_id
      AND n.kind = 'assigned' AND n.read_at IS NULL
  );
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER tasks_notify_new_assignee AFTER INSERT ON public.tasks
FOR EACH ROW WHEN (NEW.assignee_id <> app.user_id())
EXECUTE FUNCTION app.notify_assignee();--> statement-breakpoint
CREATE TRIGGER tasks_notify_assignee AFTER UPDATE OF assignee_id ON public.tasks
FOR EACH ROW WHEN (NEW.assignee_id IS DISTINCT FROM OLD.assignee_id AND NEW.assignee_id <> app.user_id())
EXECUTE FUNCTION app.notify_assignee();--> statement-breakpoint

-- ---- plank_worker: no table access, only these functions ----

-- Claiming a row schedules its next attempt, so a crash part-way means a retry, never a loss.
CREATE FUNCTION app.claim_notification_emails(batch integer)
RETURNS TABLE (
  id uuid, email text, kind public.notification_kind, actor_name text,
  workspace_name text, workspace_slug text, board_key text, task_number integer, task_title text
)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  WITH due AS (
    SELECT n.id FROM public.notifications n
    WHERE n.emailed_at IS NULL AND n.read_at IS NULL AND n.email_due_at <= now() AND n.email_attempts < 5
    ORDER BY n.email_due_at LIMIT batch FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.notifications n
    SET email_attempts = n.email_attempts + 1, email_due_at = now() + interval '30 minutes' * power(4, n.email_attempts)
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
$$;--> statement-breakpoint

CREATE FUNCTION app.finish_notification_email(notification uuid) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.notifications SET emailed_at = now() WHERE id = notification
$$;--> statement-breakpoint

CREATE FUNCTION app.claim_storage_deletions(batch integer) RETURNS TABLE (id uuid, object_key text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  WITH due AS (
    SELECT d.id FROM public.storage_deletions d
    WHERE d.due_at <= now() ORDER BY d.due_at LIMIT batch FOR UPDATE SKIP LOCKED
  )
  UPDATE public.storage_deletions d
  SET attempts = d.attempts + 1, due_at = now() + least(interval '30 minutes' * power(2, least(d.attempts, 10)), interval '1 day')
  FROM due WHERE d.id = due.id
  RETURNING d.id, d.object_key
$$;--> statement-breakpoint

CREATE FUNCTION app.finish_storage_deletion(deletion uuid) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.storage_deletions WHERE id = deletion
$$;--> statement-breakpoint

-- Removing the rows queues whatever was uploaded for deletion.
CREATE FUNCTION app.expire_uploads() RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  WITH expired AS (
    DELETE FROM public.attachments WHERE ready_at IS NULL AND created_at < now() - interval '1 day' RETURNING 1
  )
  SELECT count(*)::int FROM expired
$$;--> statement-breakpoint

REVOKE EXECUTE ON FUNCTION
  app.queue_storage_deletion(), app.notify_assignee(),
  app.claim_notification_emails(integer), app.finish_notification_email(uuid),
  app.claim_storage_deletions(integer), app.finish_storage_deletion(uuid), app.expire_uploads()
FROM PUBLIC;--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO plank_worker;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION
  app.claim_notification_emails(integer), app.finish_notification_email(uuid),
  app.claim_storage_deletions(integer), app.finish_storage_deletion(uuid), app.expire_uploads()
TO plank_worker;
