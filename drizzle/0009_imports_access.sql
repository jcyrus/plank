-- ---- Imports: admins only ----

GRANT SELECT, INSERT, DELETE ON public.imports TO plank_app;--> statement-breakpoint
CREATE POLICY imports_select ON public.imports FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint
CREATE POLICY imports_insert ON public.imports FOR INSERT TO plank_app
  WITH CHECK (
    workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin'
    AND created_by = (SELECT app.user_id())
  );--> statement-breakpoint
-- Takes the imported tasks with it.
CREATE POLICY imports_delete ON public.imports FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint

DROP POLICY tasks_insert ON public.tasks;--> statement-breakpoint
CREATE POLICY tasks_insert ON public.tasks FOR INSERT TO plank_app
  WITH CHECK (
    workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()) AND created_by = (SELECT app.user_id())
    AND (import_id IS NULL OR (SELECT app.active_role()) = 'admin')
  );--> statement-breakpoint

-- Imported comments have no author here, so they can never pass for something a member wrote.
CREATE POLICY comments_import ON public.comments FOR INSERT TO plank_app
  WITH CHECK (
    workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin' AND author_id IS NULL
    AND EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.workspace_id = comments.workspace_id AND t.id = comments.task_id AND t.import_id IS NOT NULL
    )
  );--> statement-breakpoint

-- ---- Only imported rows choose their number, author name or creation date ----

CREATE OR REPLACE FUNCTION app.number_task() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.import_id IS NOT NULL AND NEW.number > 0 THEN
    UPDATE public.boards b SET next_task_number = greatest(b.next_task_number, NEW.number + 1)
    WHERE b.id = NEW.board_id AND b.workspace_id = NEW.workspace_id;
    RETURN NEW;
  END IF;
  IF NEW.import_id IS NULL THEN
    NEW.created_at := now();
  END IF;
  UPDATE public.boards b SET next_task_number = b.next_task_number + 1
  WHERE b.id = NEW.board_id AND b.workspace_id = NEW.workspace_id
  RETURNING b.next_task_number - 1 INTO NEW.number;
  -- No such board: leave a valid row for the foreign key to refuse.
  NEW.number := coalesce(NEW.number, 0);
  RETURN NEW;
END
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.name_comment_author() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.author_id IS NOT NULL THEN
    NEW.created_at := now();
    SELECT u.name INTO NEW.author_name FROM public.users u WHERE u.id = NEW.author_id;
  END IF;
  NEW.author_name := coalesce(nullif(NEW.author_name, ''), 'Former member');
  RETURN NEW;
END
$$;--> statement-breakpoint

-- An import must not email everyone about every old task.
DROP TRIGGER tasks_notify_new_assignee ON public.tasks;--> statement-breakpoint
CREATE TRIGGER tasks_notify_new_assignee AFTER INSERT ON public.tasks
FOR EACH ROW WHEN (NEW.import_id IS NULL AND NEW.assignee_id <> app.user_id())
EXECUTE FUNCTION app.notify_assignee();
