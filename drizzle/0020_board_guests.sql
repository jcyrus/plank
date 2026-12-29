CREATE TABLE "board_guests" (
	"workspace_id" uuid NOT NULL,
	"board_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	CONSTRAINT "board_guests_workspace_id_board_id_user_id_pk" PRIMARY KEY("workspace_id","board_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "board_guests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_recipient_fk";
--> statement-breakpoint
ALTER TABLE "saved_filters" DROP CONSTRAINT "saved_filters_member_fk";
--> statement-breakpoint
ALTER TABLE "task_assignees" DROP CONSTRAINT "task_assignees_member_fk";
--> statement-breakpoint
DROP INDEX "invitations_one_pending_idx";--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "board_id" uuid;--> statement-breakpoint
ALTER TABLE "board_guests" ADD CONSTRAINT "board_guests_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_guests" ADD CONSTRAINT "board_guests_workspace_id_board_id_boards_workspace_id_id_fk" FOREIGN KEY ("workspace_id","board_id") REFERENCES "public"."boards"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_guests" ADD CONSTRAINT "board_guests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_guests_user_idx" ON "board_guests" USING btree ("workspace_id","user_id");--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitation_board_fk" FOREIGN KEY ("workspace_id","board_id") REFERENCES "public"."boards"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_filters" ADD CONSTRAINT "saved_filters_member_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_assignees" ADD CONSTRAINT "task_assignees_member_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pending_guest_idx" ON "invitations" USING btree ("workspace_id","board_id","email") WHERE "invitations"."accepted_at" is null and "invitations"."board_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_one_pending_idx" ON "invitations" USING btree ("workspace_id","email") WHERE "invitations"."accepted_at" is null and "invitations"."board_id" is null;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "guest_role" CHECK ("invitations"."board_id" is null or "invitations"."role" = 'member');
GRANT SELECT(board_id) ON public.invitations TO plank_app;
GRANT SELECT, DELETE ON public.board_guests TO plank_app;
CREATE POLICY guest_management ON public.board_guests TO plank_app
 USING (workspace_id=app.workspace_id() AND app.active_role()='admin');
CREATE POLICY guest_contacts ON public.users FOR SELECT TO plank_app
 USING (app.active_role()='admin' AND EXISTS (SELECT FROM public.board_guests g WHERE g.user_id=users.id AND g.workspace_id=app.workspace_id()));

-- Only expose branding for navigation. No workspace role or workspace row is granted.
CREATE FUNCTION app.guest_spaces() RETURNS TABLE(id uuid, slug text, name text, accent public.workspace_accent)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT w.id,w.slug,w.name,w.accent FROM public.workspaces w
 WHERE EXISTS (SELECT FROM public.board_guests g WHERE g.workspace_id=w.id AND g.user_id=app.user_id())
$$;

CREATE OR REPLACE FUNCTION app.role_on(w uuid,b uuid,u uuid) RETURNS public.workspace_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN m.role='admin' THEN m.role
   WHEN m.role IS NOT NULL THEN coalesce(g.role, CASE WHEN x.visibility='workspace' THEN m.role END)
   WHEN EXISTS (SELECT FROM public.board_guests v WHERE v.workspace_id=w AND v.board_id=b AND v.user_id=u)
   THEN 'member'::public.workspace_role END
 FROM public.boards x LEFT JOIN public.memberships m ON m.workspace_id=w AND m.user_id=u
 LEFT JOIN public.board_memberships g ON g.workspace_id=w AND g.board_id=b AND g.user_id=u
 WHERE x.workspace_id=w AND x.id=b
$$;

-- Also used by assignment and mention policies, including bulk edits.
CREATE OR REPLACE FUNCTION app.board_person(b uuid,u uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT app.board_role(b) IS NOT NULL AND app.role_on(app.workspace_id(),b,u) IS NOT NULL AND (
 app.active_role() IS NOT NULL
 OR EXISTS (SELECT FROM public.board_guests g WHERE g.workspace_id=app.workspace_id() AND g.board_id=b AND g.user_id=u)
 OR EXISTS (SELECT FROM public.board_memberships m WHERE m.workspace_id=app.workspace_id() AND m.board_id=b AND m.user_id=u)
 OR EXISTS (SELECT FROM public.task_assignees a JOIN public.tasks t ON t.workspace_id=a.workspace_id AND t.id=a.task_id
 WHERE a.workspace_id=app.workspace_id() AND t.board_id=b AND a.user_id=u))
$$;
CREATE FUNCTION app.board_people(b uuid) RETURNS TABLE(id uuid,name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT u.id,CASE WHEN app.active_role() IS NULL AND (u.name='' OR strpos(u.name,'@')>0)
    THEN 'Participant' ELSE coalesce(nullif(u.name,''),u.email) END
 FROM (
 SELECT m.user_id FROM public.memberships m WHERE m.workspace_id=app.workspace_id()
 UNION ALL SELECT g.user_id FROM public.board_guests g WHERE g.workspace_id=app.workspace_id() AND g.board_id=b
 ) p JOIN public.users u ON u.id=p.user_id WHERE app.board_person(b,u.id)
 ORDER BY lower(u.name),u.id
$$;
CREATE FUNCTION app.visible_label(label uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS (SELECT FROM public.task_labels l WHERE l.workspace_id=app.workspace_id()
   AND l.label_id=label AND app.task_role(l.task_id) IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION app.visible_label(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.visible_label(uuid) TO plank_app;
CREATE POLICY guest_labels ON public.labels FOR SELECT TO plank_app
 USING (workspace_id=app.workspace_id() AND app.visible_label(id));
CREATE POLICY visible_label_only ON public.task_labels AS RESTRICTIVE FOR INSERT TO plank_app
 WITH CHECK (app.active_role() IS NOT NULL OR app.visible_label(label_id));
CREATE POLICY internal_memory ON public.board_memories AS RESTRICTIVE TO plank_app USING (app.active_role() IS NOT NULL);

-- Losing membership used to cascade via foreign keys. Retain that cleanup for both access paths.
CREATE FUNCTION app.cleanup_participant() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b uuid;
BEGIN
 IF TG_TABLE_NAME='board_guests' THEN
   b:=OLD.board_id;
   IF app.role_on(OLD.workspace_id,b,OLD.user_id) IS NOT NULL THEN RETURN NULL; END IF;
 END IF;
 DELETE FROM public.task_assignees a USING public.tasks t WHERE a.workspace_id=OLD.workspace_id AND a.user_id=OLD.user_id
 AND t.workspace_id=a.workspace_id AND t.id=a.task_id AND (b IS NULL OR t.board_id=b);
 DELETE FROM public.notifications n USING public.tasks t WHERE n.workspace_id=OLD.workspace_id AND n.recipient_id=OLD.user_id
 AND t.workspace_id=n.workspace_id AND t.id=n.task_id AND (b IS NULL OR t.board_id=b);
 DELETE FROM public.saved_filters f WHERE f.workspace_id=OLD.workspace_id AND f.user_id=OLD.user_id AND (b IS NULL OR f.board_id=b);
 RETURN NULL;
END $$;
CREATE TRIGGER guest_removed AFTER DELETE ON public.board_guests FOR EACH ROW EXECUTE FUNCTION app.cleanup_participant();
CREATE TRIGGER member_removed AFTER DELETE ON public.memberships FOR EACH ROW EXECUTE FUNCTION app.cleanup_participant();

DROP FUNCTION app.preview_invitation(text);
CREATE FUNCTION app.preview_invitation(hashed_token text)
RETURNS TABLE (workspace_name text, workspace_slug text, workspace_accent public.workspace_accent, email text, role public.workspace_role, board_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT w.name,w.slug,w.accent,i.email,i.role,b.name FROM public.invitations i
 JOIN public.workspaces w ON w.id=i.workspace_id LEFT JOIN public.boards b ON b.workspace_id=w.id AND b.id=i.board_id
 WHERE i.token_hash=hashed_token AND i.accepted_at IS NULL AND i.expires_at>now()
$$;
CREATE OR REPLACE FUNCTION app.accept_invitation(hashed_token text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE invite public.invitations; destination text;
BEGIN
 -- Serialize simultaneous workspace and guest joins for the same account.
 PERFORM FROM public.users WHERE id=app.user_id() FOR UPDATE;
 SELECT i.* INTO invite FROM public.invitations i
 JOIN public.users u ON u.id=app.user_id() AND u.email=i.email AND u.email_verified
 WHERE i.token_hash=hashed_token AND i.accepted_at IS NULL AND i.expires_at>now() FOR UPDATE OF i;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT slug INTO destination FROM public.workspaces WHERE id=invite.workspace_id;
 IF invite.board_id IS NOT NULL THEN
   IF app.role_in(invite.workspace_id) IS NOT NULL THEN RETURN NULL; END IF;
   INSERT INTO public.board_guests VALUES(invite.workspace_id,invite.board_id,app.user_id()) ON CONFLICT DO NOTHING;
   SELECT destination||'/b/'||b.key INTO destination FROM public.boards b WHERE b.id=invite.board_id AND b.workspace_id=invite.workspace_id;
 ELSE
   INSERT INTO public.memberships(workspace_id,user_id,role) VALUES(invite.workspace_id,app.user_id(),invite.role) ON CONFLICT DO NOTHING;
   INSERT INTO public.board_memberships(workspace_id,board_id,user_id,role)
     SELECT workspace_id,board_id,user_id,'member' FROM public.board_guests WHERE workspace_id=invite.workspace_id AND user_id=app.user_id()
     ON CONFLICT DO NOTHING;
   DELETE FROM public.board_guests WHERE workspace_id=invite.workspace_id AND user_id=app.user_id();
   DELETE FROM public.invitations WHERE workspace_id=invite.workspace_id AND email=invite.email AND board_id IS NOT NULL AND accepted_at IS NULL;
 END IF;
 UPDATE public.invitations SET accepted_at=now() WHERE id=invite.id;
 RETURN destination;
END $$;
REVOKE ALL ON FUNCTION app.cleanup_participant(),app.guest_spaces(),app.board_people(uuid),app.preview_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.guest_spaces(),app.board_people(uuid),app.preview_invitation(text) TO plank_app;

-- A visible file or inbox item can credit its author without exposing their user record.
CREATE FUNCTION app.task_contact(t uuid,u uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT nullif(p.name,'') FROM public.users p WHERE p.id=u AND app.task_role(t) IS NOT NULL
 AND strpos(p.name,'@')=0 AND (
   EXISTS (SELECT FROM public.attachments a WHERE a.workspace_id=app.workspace_id() AND a.task_id=t AND a.uploaded_by=u AND a.ready_at IS NOT NULL)
   OR EXISTS (SELECT FROM public.notifications n WHERE n.workspace_id=app.workspace_id() AND n.task_id=t AND n.actor_id=u AND n.recipient_id=app.user_id())
 )
$$;
REVOKE ALL ON FUNCTION app.task_contact(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.task_contact(uuid,uuid) TO plank_app;
