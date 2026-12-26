-- Roles plank_app and plank_auth are created by scripts/migrate.ts before this runs.
--
-- RLS is enabled but not FORCEd: the SECURITY DEFINER functions below run as the table owner and
-- must read memberships without recursing into its policies. The app never connects as the owner;
-- src/lib/db/pool.ts refuses to run if it does.

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;--> statement-breakpoint
CREATE SCHEMA app;--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO plank_app, plank_auth;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO plank_app, plank_auth;--> statement-breakpoint
-- New functions are private until granted.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;--> statement-breakpoint

-- ---- Request context, set per transaction by src/lib/db/context.ts ----

CREATE FUNCTION app.user_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;--> statement-breakpoint

CREATE FUNCTION app.workspace_id() RETURNS uuid
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT nullif(current_setting('app.workspace_id', true), '')::uuid
$$;--> statement-breakpoint

-- ---- Policy helpers ----

CREATE FUNCTION app.role_in(workspace uuid) RETURNS public.workspace_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.role FROM public.memberships m
  WHERE m.workspace_id = workspace AND m.user_id = app.user_id()
$$;--> statement-breakpoint

-- The current user's role in the active workspace, or NULL if they are not a member.
CREATE FUNCTION app.active_role() RETURNS public.workspace_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT app.role_in(app.workspace_id())
$$;--> statement-breakpoint

CREATE FUNCTION app.shares_active_workspace(other_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT app.active_role() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.workspace_id = app.workspace_id() AND m.user_id = other_user
  )
$$;--> statement-breakpoint

CREATE FUNCTION app.is_operator() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.instance_operators o WHERE o.user_id = app.user_id())
$$;--> statement-breakpoint

-- ---- Operations that cross the policy boundary ----

CREATE FUNCTION app.create_workspace(workspace_slug text, workspace_name text, workspace_accent public.workspace_accent)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  new_id uuid;
BEGIN
  IF NOT app.is_operator() THEN
    RAISE EXCEPTION 'only instance operators can create workspaces' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO public.workspaces (slug, name, accent)
  VALUES (workspace_slug, workspace_name, workspace_accent)
  RETURNING id INTO new_id;
  INSERT INTO public.memberships (workspace_id, user_id, role) VALUES (new_id, app.user_id(), 'admin');
  RETURN new_id;
END
$$;--> statement-breakpoint

-- What the holder of an invitation token may see before signing in.
CREATE FUNCTION app.preview_invitation(hashed_token text)
RETURNS TABLE (workspace_name text, workspace_slug text, workspace_accent public.workspace_accent, email text, role public.workspace_role)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT w.name, w.slug, w.accent, i.email, i.role
  FROM public.invitations i JOIN public.workspaces w ON w.id = i.workspace_id
  WHERE i.token_hash = hashed_token AND i.accepted_at IS NULL AND i.expires_at > now()
$$;--> statement-breakpoint

-- Returns the workspace slug, or NULL if the invitation is unusable by the current user.
-- An existing member keeps their role.
CREATE FUNCTION app.accept_invitation(hashed_token text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  invite public.invitations;
BEGIN
  SELECT i.* INTO invite
  FROM public.invitations i
  JOIN public.users u ON u.id = app.user_id() AND u.email = i.email AND u.email_verified
  WHERE i.token_hash = hashed_token AND i.accepted_at IS NULL AND i.expires_at > now()
  FOR UPDATE OF i;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  UPDATE public.invitations SET accepted_at = now() WHERE id = invite.id;
  INSERT INTO public.memberships (workspace_id, user_id, role)
  VALUES (invite.workspace_id, app.user_id(), invite.role)
  ON CONFLICT DO NOTHING;
  RETURN (SELECT w.slug FROM public.workspaces w WHERE w.id = invite.workspace_id);
END
$$;--> statement-breakpoint

-- Invite-only signup: an account may be created only for an address with a live invitation.
CREATE FUNCTION app.registration_allowed(address text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.invitations i
    WHERE i.email = lower(address) AND i.accepted_at IS NULL AND i.expires_at > now()
  )
$$;--> statement-breakpoint

-- ---- A workspace always keeps an admin ----

CREATE FUNCTION app.keep_last_admin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF OLD.role = 'admin' AND (TG_OP = 'DELETE' OR NEW.role <> 'admin') THEN
    -- Serialises concurrent demotions. No row means the whole workspace is being deleted.
    PERFORM 1 FROM public.workspaces w WHERE w.id = OLD.workspace_id FOR NO KEY UPDATE;
    IF FOUND AND NOT EXISTS (
      SELECT 1 FROM public.memberships m
      WHERE m.workspace_id = OLD.workspace_id AND m.role = 'admin' AND m.user_id <> OLD.user_id
    ) THEN
      RAISE EXCEPTION 'a workspace must keep at least one admin'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'memberships_keep_last_admin';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;--> statement-breakpoint
CREATE TRIGGER memberships_keep_last_admin BEFORE UPDATE OR DELETE ON public.memberships
FOR EACH ROW EXECUTE FUNCTION app.keep_last_admin();--> statement-breakpoint

-- ---- Function grants ----

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION
  app.user_id(), app.workspace_id(), app.role_in(uuid), app.active_role(),
  app.shares_active_workspace(uuid), app.is_operator(),
  app.create_workspace(text, text, public.workspace_accent),
  app.preview_invitation(text), app.accept_invitation(text)
TO plank_app;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.registration_allowed(text) TO plank_auth;--> statement-breakpoint

-- ---- plank_auth: identity tables only ----

GRANT SELECT, INSERT, UPDATE ON public.users TO plank_auth;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.sessions, public.accounts, public.verifications, public.rate_limits
TO plank_auth;--> statement-breakpoint
CREATE POLICY users_auth ON public.users TO plank_auth USING (true) WITH CHECK (true);--> statement-breakpoint

-- ---- plank_app: column grants narrow what each policy can touch ----

GRANT SELECT (id, name, email) ON public.users TO plank_app;--> statement-breakpoint
GRANT UPDATE (name) ON public.users TO plank_app;--> statement-breakpoint
CREATE POLICY users_select ON public.users FOR SELECT TO plank_app
  USING (id = (SELECT app.user_id()) OR app.shares_active_workspace(id));--> statement-breakpoint
CREATE POLICY users_update_self ON public.users FOR UPDATE TO plank_app
  USING (id = (SELECT app.user_id())) WITH CHECK (id = (SELECT app.user_id()));--> statement-breakpoint

-- Members see every workspace they belong to, which feeds the switcher.
GRANT SELECT ON public.workspaces TO plank_app;--> statement-breakpoint
GRANT UPDATE (name, accent) ON public.workspaces TO plank_app;--> statement-breakpoint
CREATE POLICY workspaces_select ON public.workspaces FOR SELECT TO plank_app
  USING (app.role_in(id) IS NOT NULL);--> statement-breakpoint
CREATE POLICY workspaces_update ON public.workspaces FOR UPDATE TO plank_app
  USING (id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin')
  WITH CHECK (id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint

-- No INSERT: memberships come only from create_workspace and accept_invitation.
GRANT SELECT, DELETE ON public.memberships TO plank_app;--> statement-breakpoint
GRANT UPDATE (role) ON public.memberships TO plank_app;--> statement-breakpoint
CREATE POLICY memberships_select ON public.memberships FOR SELECT TO plank_app
  USING (
    user_id = (SELECT app.user_id())
    OR (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL)
  );--> statement-breakpoint
CREATE POLICY memberships_update ON public.memberships FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin')
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint
CREATE POLICY memberships_delete ON public.memberships FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint

-- token_hash is write-only for the app, and accepted_at is set only by accept_invitation.
GRANT SELECT (id, workspace_id, email, role, expires_at, accepted_at, invited_by, created_at)
  ON public.invitations TO plank_app;--> statement-breakpoint
GRANT INSERT, DELETE ON public.invitations TO plank_app;--> statement-breakpoint
CREATE POLICY invitations_select ON public.invitations FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');--> statement-breakpoint
CREATE POLICY invitations_insert ON public.invitations FOR INSERT TO plank_app
  WITH CHECK (
    workspace_id = (SELECT app.workspace_id())
    AND (SELECT app.active_role()) = 'admin'
    AND invited_by = (SELECT app.user_id())
    AND accepted_at IS NULL
  );--> statement-breakpoint
CREATE POLICY invitations_delete ON public.invitations FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) = 'admin');
