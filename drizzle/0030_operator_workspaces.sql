-- Return only directory fields. Neither this function nor editing the flag creates a membership.
CREATE FUNCTION app.operator_workspaces(sid uuid, search text)
RETURNS TABLE(id uuid, slug text, name text, accent public.workspace_accent, members bigint, admins bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT w.id, w.slug, w.name, w.accent, count(m.user_id), count(*) FILTER (WHERE m.role = 'admin')
  FROM public.workspaces w LEFT JOIN public.memberships m ON m.workspace_id = w.id
  WHERE app.can_manage_people(sid) AND
    (strpos(w.slug, lower(search)) > 0 OR strpos(lower(w.name), lower(search)) > 0)
  GROUP BY w.id ORDER BY w.slug = lower(search) DESC, w.slug LIMIT 51
$$;
--> statement-breakpoint
CREATE FUNCTION app.edit_workspace(sid uuid, target uuid, old_name text, old_accent public.workspace_accent,
  new_name text, new_accent public.workspace_accent) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT app.can_manage_people(sid) OR char_length(trim(new_name)) NOT BETWEEN 1 AND 80 THEN RETURN false; END IF;
  UPDATE public.workspaces SET name = trim(new_name), accent = new_accent
    WHERE id = target AND name = old_name AND accent = old_accent
      AND (name, accent) IS DISTINCT FROM (trim(new_name), new_accent);
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.operator_events(actor_id, target_id, action) VALUES (app.user_id(), target, 'workspace');
  RETURN true;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.operator_history(sid uuid)
RETURNS TABLE(actor text, target text, action text, occurred timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN e.actor_id IS NULL THEN 'Database administrator' ELSE coalesce(a.email, e.actor_id::text) END,
    coalesce(w.slug, t.email, e.target_id::text), e.action, e.created_at
  FROM public.operator_events e LEFT JOIN public.users a ON a.id = e.actor_id
    LEFT JOIN public.users t ON t.id = e.target_id AND e.action <> 'workspace'
    LEFT JOIN public.workspaces w ON w.id = e.target_id AND e.action = 'workspace'
  WHERE app.can_manage_people(sid) ORDER BY e.created_at DESC, e.id LIMIT 50
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.operator_workspaces(uuid,text),
  app.edit_workspace(uuid,uuid,text,public.workspace_accent,text,public.workspace_accent) TO plank_app;
--> statement-breakpoint
CREATE FUNCTION app.start_operator_check(kind text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT app.is_operator() OR kind IS NULL OR kind NOT IN ('mail','storage') THEN RETURN false; END IF;
  INSERT INTO public.rate_limits AS r (key, count, last_request)
    VALUES ('diagnostic:' || kind || ':' || app.user_id(), 1, (extract(epoch FROM now()) * 1000)::bigint)
    ON CONFLICT (key) DO UPDATE SET last_request = excluded.last_request
      WHERE r.last_request <= excluded.last_request - 60000;
  RETURN FOUND;
END
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.start_operator_check(text) TO plank_app;
