CREATE TYPE "public"."board_visibility" AS ENUM('workspace', 'restricted');--> statement-breakpoint
CREATE TABLE "board_memberships" (
	"workspace_id" uuid NOT NULL,
	"board_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "workspace_role" NOT NULL,
	CONSTRAINT "board_memberships_workspace_id_board_id_user_id_pk" PRIMARY KEY("workspace_id","board_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "board_memberships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "visibility" "board_visibility" DEFAULT 'workspace' NOT NULL;--> statement-breakpoint
ALTER TABLE "board_memberships" ADD CONSTRAINT "board_memberships_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_memberships" ADD CONSTRAINT "board_memberships_workspace_id_board_id_boards_workspace_id_id_fk" FOREIGN KEY ("workspace_id","board_id") REFERENCES "public"."boards"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_memberships" ADD CONSTRAINT "board_memberships_workspace_id_user_id_memberships_workspace_id_user_id_fk" FOREIGN KEY ("workspace_id","user_id") REFERENCES "public"."memberships"("workspace_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_memberships_user_idx" ON "board_memberships" USING btree ("workspace_id","user_id");
-- Internal lookup also used by maintenance, which has no active tenant.
CREATE FUNCTION app.role_on(w uuid, b uuid, u uuid) RETURNS public.workspace_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN m.role='admin' THEN m.role ELSE coalesce(g.role, CASE WHEN x.visibility='workspace' THEN m.role END) END
 FROM public.boards x JOIN public.memberships m ON m.workspace_id=x.workspace_id AND m.user_id=u
 LEFT JOIN public.board_memberships g ON g.workspace_id=w AND g.board_id=b AND g.user_id=u
 WHERE x.workspace_id=w AND x.id=b
$$;
CREATE FUNCTION app.board_role(b uuid) RETURNS public.workspace_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT app.role_on(app.workspace_id(),b,app.user_id())
$$;
CREATE FUNCTION app.task_role(t uuid) RETURNS public.workspace_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT app.board_role(board_id) FROM public.tasks WHERE workspace_id=app.workspace_id() AND id=t
$$;
CREATE FUNCTION app.board_person(b uuid,u uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT app.board_role(b) IS NOT NULL AND app.role_on(app.workspace_id(),b,u) IS NOT NULL
$$;
CREATE FUNCTION app.task_person(t uuid,u uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT app.board_person(board_id,u) FROM public.tasks WHERE workspace_id=app.workspace_id() AND id=t
$$;
REVOKE ALL ON FUNCTION app.role_on(uuid,uuid,uuid),app.board_role(uuid),app.task_role(uuid),app.board_person(uuid,uuid),app.task_person(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.board_role(uuid),app.task_role(uuid),app.board_person(uuid,uuid),app.task_person(uuid,uuid) TO plank_app;

GRANT SELECT,INSERT,UPDATE(role),DELETE ON public.board_memberships TO plank_app;
CREATE POLICY manage_board_members ON public.board_memberships TO plank_app
 USING (workspace_id=app.workspace_id() AND app.board_role(board_id)='admin')
 WITH CHECK (workspace_id=app.workspace_id() AND app.board_role(board_id)='admin'
 AND EXISTS (SELECT FROM public.memberships m WHERE m.workspace_id=app.workspace_id() AND m.user_id=board_memberships.user_id AND m.role <> 'admin'));

GRANT UPDATE(visibility) ON public.boards TO plank_app;
-- Board admins can only rename. Counter updates run as owner.
CREATE FUNCTION app.guard_board_settings() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF app.active_role() IS DISTINCT FROM 'admin' THEN RAISE insufficient_privilege; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_board_settings BEFORE UPDATE OF position,visibility ON public.boards
 FOR EACH ROW EXECUTE FUNCTION app.guard_board_settings();

-- Remove orphaned assignments and queued notifications after access changes.
CREATE FUNCTION app.cleanup_access() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w uuid; b uuid; u uuid;
BEGIN
 IF TG_TABLE_NAME='boards' THEN w:=NEW.workspace_id; b:=NEW.id;
 ELSIF TG_TABLE_NAME='memberships' THEN w:=NEW.workspace_id; u:=NEW.user_id;
 ELSE w:=OLD.workspace_id; b:=OLD.board_id; u:=OLD.user_id;
 END IF;
 DELETE FROM public.task_assignees a USING public.tasks t WHERE a.workspace_id=w AND t.workspace_id=w AND t.id=a.task_id
 AND (b IS NULL OR t.board_id=b) AND (u IS NULL OR a.user_id=u) AND app.role_on(w,t.board_id,a.user_id) IS NULL;
 DELETE FROM public.notifications n USING public.tasks t WHERE n.workspace_id=w AND t.workspace_id=w AND t.id=n.task_id
 AND (b IS NULL OR t.board_id=b) AND (u IS NULL OR n.recipient_id=u) AND app.role_on(w,t.board_id,n.recipient_id) IS NULL;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.cleanup_access(),app.guard_board_settings() FROM PUBLIC;
CREATE TRIGGER cleanup_visibility AFTER UPDATE OF visibility ON public.boards FOR EACH ROW EXECUTE FUNCTION app.cleanup_access();
CREATE TRIGGER cleanup_member AFTER UPDATE OF role ON public.memberships FOR EACH ROW EXECUTE FUNCTION app.cleanup_access();
CREATE TRIGGER cleanup_override AFTER DELETE ON public.board_memberships FOR EACH ROW EXECUTE FUNCTION app.cleanup_access();
DROP POLICY boards_select ON public.boards;
CREATE POLICY boards_select ON public.boards FOR SELECT TO plank_app USING (workspace_id=app.workspace_id() AND (app.active_role()='admin' OR app.board_role(id) IS NOT NULL));
DROP POLICY columns_select ON public.columns;
CREATE POLICY columns_select ON public.columns FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) IS NOT NULL);
DROP POLICY tasks_select ON public.tasks;
CREATE POLICY tasks_select ON public.tasks FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) IS NOT NULL);
DROP POLICY task_labels_select ON public.task_labels;
CREATE POLICY task_labels_select ON public.task_labels FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IS NOT NULL);
DROP POLICY comments_select ON public.comments;
CREATE POLICY comments_select ON public.comments FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IS NOT NULL);
DROP POLICY boards_update ON public.boards;
CREATE POLICY boards_update ON public.boards FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.board_role(id) = 'admin')
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND app.board_role(id) = 'admin');
DROP POLICY columns_insert ON public.columns;
CREATE POLICY columns_insert ON public.columns FOR INSERT TO plank_app
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) = 'admin');
DROP POLICY columns_update ON public.columns;
CREATE POLICY columns_update ON public.columns FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) = 'admin')
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) = 'admin');
DROP POLICY columns_delete ON public.columns;
CREATE POLICY columns_delete ON public.columns FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) = 'admin');
DROP POLICY tasks_insert ON public.tasks;
CREATE POLICY tasks_insert ON public.tasks FOR INSERT TO plank_app
  WITH CHECK (
    workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) IN ('admin','member') AND created_by = (SELECT app.user_id())
    AND (import_id IS NULL OR (SELECT app.active_role()) = 'admin')
  );
DROP POLICY tasks_update ON public.tasks;
CREATE POLICY tasks_update ON public.tasks FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) IN ('admin','member'))
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) IN ('admin','member'));
DROP POLICY tasks_delete ON public.tasks;
CREATE POLICY tasks_delete ON public.tasks FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) = 'admin');
DROP POLICY task_labels_insert ON public.task_labels;
CREATE POLICY task_labels_insert ON public.task_labels FOR INSERT TO plank_app
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IN ('admin','member'));
DROP POLICY task_labels_delete ON public.task_labels;
CREATE POLICY task_labels_delete ON public.task_labels FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IN ('admin','member'));
DROP POLICY comments_insert ON public.comments;
CREATE POLICY comments_insert ON public.comments FOR INSERT TO plank_app
  WITH CHECK (
    workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IN ('admin','member') AND author_id = (SELECT app.user_id())
  );
DROP POLICY comments_update ON public.comments;
CREATE POLICY comments_update ON public.comments FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IN ('admin','member') AND author_id = (SELECT app.user_id()))
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IN ('admin','member') AND author_id = (SELECT app.user_id()));
DROP POLICY comments_delete ON public.comments;
CREATE POLICY comments_delete ON public.comments FOR DELETE TO plank_app
  USING (
    workspace_id = (SELECT app.workspace_id())
    AND (app.task_role(task_id) = 'admin' OR (app.task_role(task_id) IN ('admin','member') AND author_id = (SELECT app.user_id())))
  );
DROP POLICY attachments_select ON public.attachments;
CREATE POLICY attachments_select ON public.attachments FOR SELECT TO plank_app
  USING (
    workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IS NOT NULL
    AND (ready_at IS NOT NULL OR uploaded_by = (SELECT app.user_id()))
  );
DROP POLICY attachments_insert ON public.attachments;
CREATE POLICY attachments_insert ON public.attachments FOR INSERT TO plank_app
  WITH CHECK (
    workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IN ('admin','member') AND uploaded_by = (SELECT app.user_id())
  );
DROP POLICY attachments_update ON public.attachments;
CREATE POLICY attachments_update ON public.attachments FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IN ('admin','member') AND uploaded_by = (SELECT app.user_id()))
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IN ('admin','member') AND uploaded_by = (SELECT app.user_id()));
DROP POLICY attachments_delete ON public.attachments;
CREATE POLICY attachments_delete ON public.attachments FOR DELETE TO plank_app
  USING (
    workspace_id = (SELECT app.workspace_id())
    AND (app.task_role(task_id) = 'admin' OR (app.task_role(task_id) IN ('admin','member') AND uploaded_by = (SELECT app.user_id())))
  );
DROP POLICY notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications FOR SELECT TO plank_app
  USING (
    workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IS NOT NULL
    AND recipient_id = (SELECT app.user_id())
  );
DROP POLICY notifications_update ON public.notifications;
CREATE POLICY notifications_update ON public.notifications FOR UPDATE TO plank_app
  USING (
    workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IS NOT NULL
    AND recipient_id = (SELECT app.user_id())
  )
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND recipient_id = (SELECT app.user_id()));
DROP POLICY notifications_insert ON public.notifications;
CREATE POLICY notifications_insert ON public.notifications FOR INSERT TO plank_app
  WITH CHECK (
    workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IN ('admin','member')
    AND actor_id = (SELECT app.user_id()) AND kind = 'mentioned'
   AND app.task_person(task_id,recipient_id));
DROP POLICY task_assignees_select ON public.task_assignees;
CREATE POLICY task_assignees_select ON public.task_assignees FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IS NOT NULL);
DROP POLICY task_assignees_insert ON public.task_assignees;
CREATE POLICY task_assignees_insert ON public.task_assignees FOR INSERT TO plank_app
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IN ('admin','member') AND app.task_person(task_id,user_id));
DROP POLICY task_assignees_delete ON public.task_assignees;
CREATE POLICY task_assignees_delete ON public.task_assignees FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.task_role(task_id) IN ('admin','member'));
DROP POLICY saved_filters_own ON public.saved_filters;
CREATE POLICY saved_filters_own ON public.saved_filters FOR ALL TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND user_id = (SELECT app.user_id()) AND app.board_role(board_id) IS NOT NULL)
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND user_id = (SELECT app.user_id()) AND app.board_role(board_id) IS NOT NULL);
CREATE OR REPLACE FUNCTION app.claim_notification_emails(batch integer)
RETURNS TABLE (
  id uuid, email text, kind public.notification_kind, actor_name text,
  workspace_name text, workspace_slug text, board_key text, task_number integer, task_title text
)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  WITH due AS (
    SELECT n.id FROM public.notifications n
    WHERE EXISTS (SELECT FROM public.tasks t WHERE t.workspace_id=n.workspace_id AND t.id=n.task_id AND app.role_on(n.workspace_id,t.board_id,n.recipient_id) IS NOT NULL) AND n.emailed_at IS NULL AND n.read_at IS NULL AND n.email_due_at <= now()
      AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = n.recipient_id AND n.created_at >= u.email_since)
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
