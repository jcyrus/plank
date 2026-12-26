ALTER TABLE "workspaces" ADD COLUMN "invitation_day" date;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "invitation_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint

-- Invitations send email to any address an admin types, so each workspace gets 50 a day. The count
-- lives on the workspace because revoking deletes the invitation. plank_app cannot change it.
CREATE FUNCTION app.limit_invitations() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  used integer;
BEGIN
  UPDATE public.workspaces w SET
    invitation_count = CASE WHEN w.invitation_day = current_date THEN w.invitation_count + 1 ELSE 1 END,
    invitation_day = current_date
  WHERE w.id = NEW.workspace_id
  RETURNING w.invitation_count INTO used;
  IF used > 50 THEN
    RAISE EXCEPTION 'daily invitation limit reached'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invitations_daily_limit';
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app.limit_invitations() FROM PUBLIC;--> statement-breakpoint
-- AFTER, so rows refused by RLS are never counted against a workspace.
CREATE TRIGGER invitations_limit AFTER INSERT ON public.invitations
FOR EACH ROW EXECUTE FUNCTION app.limit_invitations();
