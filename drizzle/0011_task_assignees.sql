CREATE TABLE "task_assignees" (
	"workspace_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "task_assignees_workspace_id_task_id_user_id_pk" PRIMARY KEY("workspace_id","task_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "task_assignees" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP INDEX "tasks_assignee_idx";--> statement-breakpoint
ALTER TABLE "task_assignees" ADD CONSTRAINT "task_assignees_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_assignees" ADD CONSTRAINT "task_assignees_task_fk" FOREIGN KEY ("workspace_id","task_id") REFERENCES "public"."tasks"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_assignees" ADD CONSTRAINT "task_assignees_member_fk" FOREIGN KEY ("workspace_id","user_id") REFERENCES "public"."memberships"("workspace_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_assignees_user_idx" ON "task_assignees" USING btree ("workspace_id","user_id");--> statement-breakpoint
INSERT INTO public.task_assignees (workspace_id, task_id, user_id)
SELECT workspace_id, id, assignee_id FROM public.tasks WHERE assignee_id IS NOT NULL;--> statement-breakpoint
DROP TRIGGER tasks_notify_new_assignee ON public.tasks;--> statement-breakpoint
DROP TRIGGER tasks_notify_assignee ON public.tasks;--> statement-breakpoint
ALTER TABLE "tasks" DROP COLUMN "assignee_id";--> statement-breakpoint

GRANT SELECT, INSERT, DELETE ON public.task_assignees TO plank_app;--> statement-breakpoint
CREATE POLICY task_assignees_select ON public.task_assignees FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL);--> statement-breakpoint
CREATE POLICY task_assignees_insert ON public.task_assignees FOR INSERT TO plank_app
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()));--> statement-breakpoint
CREATE POLICY task_assignees_delete ON public.task_assignees FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.can_edit()));--> statement-breakpoint

CREATE OR REPLACE FUNCTION app.notify_assignee() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.notifications (workspace_id, recipient_id, actor_id, kind, task_id)
  SELECT NEW.workspace_id, NEW.user_id, app.user_id(), 'assigned', NEW.task_id
  -- Toggling an assignee back and forth should not pile up.
  WHERE NOT EXISTS (
    SELECT 1 FROM public.notifications n
    WHERE n.workspace_id = NEW.workspace_id AND n.task_id = NEW.task_id AND n.recipient_id = NEW.user_id
      AND n.kind = 'assigned' AND n.read_at IS NULL
  );
  RETURN NULL;
END
$$;--> statement-breakpoint
-- The importer sets app.importing for its own transaction, so that old tasks do not email everyone.
CREATE TRIGGER task_assignees_notify AFTER INSERT ON public.task_assignees
FOR EACH ROW WHEN (NEW.user_id <> app.user_id() AND coalesce(current_setting('app.importing', true), '') <> 'on')
EXECUTE FUNCTION app.notify_assignee();
