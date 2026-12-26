-- Assignees must be members of the task's workspace. Removing the member clears only the assignee;
-- Drizzle cannot express the column list, so this constraint lives here.
ALTER TABLE public.tasks ADD CONSTRAINT tasks_assignee_fk
  FOREIGN KEY (workspace_id, assignee_id) REFERENCES public.memberships (workspace_id, user_id)
  ON DELETE SET NULL (assignee_id);--> statement-breakpoint

-- Members create tasks but may not edit boards, so the counter is advanced on their behalf.
-- A task aimed at another workspace gets a number here and is then refused by RLS, which undoes it.
CREATE FUNCTION app.number_task() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.boards b SET next_task_number = b.next_task_number + 1
  WHERE b.id = NEW.board_id AND b.workspace_id = NEW.workspace_id
  RETURNING b.next_task_number - 1 INTO NEW.number;
  -- No such board: leave a valid row for the foreign key to refuse.
  NEW.number := coalesce(NEW.number, 0);
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER tasks_number BEFORE INSERT ON public.tasks
FOR EACH ROW EXECUTE FUNCTION app.number_task();--> statement-breakpoint

CREATE FUNCTION app.name_comment_author() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  SELECT coalesce(nullif(u.name, ''), 'Former member') INTO NEW.author_name
  FROM public.users u WHERE u.id = NEW.author_id;
  NEW.author_name := coalesce(NEW.author_name, 'Former member');
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER comments_author BEFORE INSERT ON public.comments
FOR EACH ROW EXECUTE FUNCTION app.name_comment_author();--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.number_task(), app.name_comment_author() FROM PUBLIC;--> statement-breakpoint

-- True when a row belongs to the active workspace and the user may work on tasks there.
CREATE FUNCTION app.can_edit() RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(app.active_role() IN ('admin', 'member'), false)
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.can_edit() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.can_edit() TO plank_app;--> statement-breakpoint

-- ---- Grants. Columns left out of UPDATE can never change: workspace, board, number, key, author. ----

GRANT SELECT, INSERT, DELETE ON
  public.boards, public.columns, public.tasks, public.labels, public.task_labels, public.comments
TO plank_app;--> statement-breakpoint
GRANT UPDATE (name, position) ON public.boards TO plank_app;--> statement-breakpoint
GRANT UPDATE (name, position) ON public.columns TO plank_app;--> statement-breakpoint
GRANT UPDATE (name, color) ON public.labels TO plank_app;--> statement-breakpoint
GRANT UPDATE (column_id, title, description, description_version, priority, assignee_id, due_date, position, archived_at)
  ON public.tasks TO plank_app;--> statement-breakpoint
GRANT UPDATE (body, edited_at) ON public.comments TO plank_app;--> statement-breakpoint

-- ---- Everyone in the workspace reads ----

CREATE POLICY boards_select ON public.boards FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL);--> statement-breakpoint
CREATE POLICY columns_select ON public.columns FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL);--> statement-breakpoint
CREATE POLICY tasks_select ON public.tasks FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL);--> statement-breakpoint
CREATE POLICY labels_select ON public.labels FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL);--> statement-breakpoint
CREATE POLICY task_labels_select ON public.task_labels FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL);--> statement-breakpoint
CREATE POLICY comments_select ON public.comments FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL);--> statement-breakpoint

-- ---- Admins manage boards, columns and labels ----

CREATE POLICY boards_insert ON public.boards FOR INSERT TO plank_app
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin' AND next_task_number = 1);--> statement-breakpoint
CREATE POLICY boards_update ON public.boards FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin')
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint
CREATE POLICY boards_delete ON public.boards FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint

CREATE POLICY columns_insert ON public.columns FOR INSERT TO plank_app
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint
CREATE POLICY columns_update ON public.columns FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin')
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint
CREATE POLICY columns_delete ON public.columns FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint

CREATE POLICY labels_insert ON public.labels FOR INSERT TO plank_app
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint
CREATE POLICY labels_update ON public.labels FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin')
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint
CREATE POLICY labels_delete ON public.labels FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint

-- ---- Admins and members work on tasks; only admins delete them ----

CREATE POLICY tasks_insert ON public.tasks FOR INSERT TO plank_app
  WITH CHECK (
    workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()) AND created_by = (SELECT app.user_id())
  );--> statement-breakpoint
CREATE POLICY tasks_update ON public.tasks FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()))
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()));--> statement-breakpoint
CREATE POLICY tasks_delete ON public.tasks FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint

CREATE POLICY task_labels_insert ON public.task_labels FOR INSERT TO plank_app
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()));--> statement-breakpoint
CREATE POLICY task_labels_delete ON public.task_labels FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()));--> statement-breakpoint

-- ---- Comments: write your own; admins may also delete anyone's ----

CREATE POLICY comments_insert ON public.comments FOR INSERT TO plank_app
  WITH CHECK (
    workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()) AND author_id = (SELECT app.user_id())
  );--> statement-breakpoint
CREATE POLICY comments_update ON public.comments FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()) AND author_id = (SELECT app.user_id()))
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()) AND author_id = (SELECT app.user_id()));--> statement-breakpoint
CREATE POLICY comments_delete ON public.comments FOR DELETE TO plank_app
  USING (
    workspace_id = (SELECT app.workspace_id())
    AND ((SELECT app.active_role()) = 'admin' OR ((SELECT app.can_edit()) AND author_id = (SELECT app.user_id())))
  );
