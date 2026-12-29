-- Only existing guests of the active workspace can receive access without an invitation.
CREATE FUNCTION app.manage_guest(target uuid, operation text, destination uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  space uuid := app.workspace_id();
  address text;
  b uuid;
BEGIN
  IF app.active_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'workspace admin required' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Use the same lock as accept_invitation, then recheck access after any wait.
  SELECT u.email INTO address FROM public.users u WHERE u.id = target AND EXISTS (
    SELECT FROM public.board_guests WHERE workspace_id = space AND user_id = target
  ) FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT FROM public.memberships WHERE workspace_id = space AND user_id = target)
    THEN RETURN false; END IF;

  IF operation = 'remove' THEN
    -- Match the board locks used for task edits and single-board removals.
    FOR b IN SELECT board_id FROM public.board_guests WHERE workspace_id = space AND user_id = target ORDER BY board_id LOOP
      PERFORM pg_advisory_xact_lock(hashtextextended(b::text, 0));
    END LOOP;
  END IF;
  PERFORM FROM public.board_guests WHERE workspace_id = space AND user_id = target ORDER BY board_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  IF operation = 'add' THEN
    INSERT INTO public.board_guests (workspace_id, board_id, user_id)
      SELECT space, id, target FROM public.boards WHERE workspace_id = space AND id = destination
      ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RETURN false; END IF;
    DELETE FROM public.invitations WHERE workspace_id = space AND email = address
      AND board_id = destination AND accepted_at IS NULL;
    RETURN true;
  ELSIF operation = 'convert' THEN
    -- Grant access before deleting guest rows so cleanup_participant keeps their work.
    INSERT INTO public.memberships (workspace_id, user_id, role) VALUES (space, target, 'member');
    INSERT INTO public.board_memberships (workspace_id, board_id, user_id, role)
      SELECT space, board_id, target, 'member' FROM public.board_guests WHERE workspace_id = space AND user_id = target;
  ELSIF operation IS DISTINCT FROM 'remove' THEN
    RETURN false;
  END IF;
  DELETE FROM public.board_guests WHERE workspace_id = space AND user_id = target;
  DELETE FROM public.invitations WHERE workspace_id = space AND email = address AND accepted_at IS NULL;
  RETURN true;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.manage_guest(uuid, text, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.manage_guest(uuid, text, uuid) TO plank_app;
