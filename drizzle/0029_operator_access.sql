CREATE TABLE "operator_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"target_id" uuid NOT NULL,
	"action" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "passkey_verified" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- The same audit and sign-out rules apply to CLI bootstrap and the web UI.
CREATE FUNCTION app.operator_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  person uuid := CASE WHEN TG_OP = 'INSERT' THEN NEW.user_id ELSE OLD.user_id END;
BEGIN
  DELETE FROM public.sessions WHERE user_id = person;
  INSERT INTO public.operator_events(actor_id, target_id, action)
    VALUES (app.user_id(), person, CASE WHEN TG_OP = 'INSERT' THEN 'grant' ELSE 'revoke' END);
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER operator_changed AFTER INSERT OR DELETE ON public.instance_operators
FOR EACH ROW EXECUTE FUNCTION app.operator_changed();
--> statement-breakpoint
CREATE FUNCTION app.can_manage_people(sid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT app.is_operator() AND EXISTS (
    SELECT FROM public.sessions s WHERE s.id = sid AND s.user_id = app.user_id()
    AND s.passkey_verified AND s.expires_at > now() AND s.created_at > now() - interval '10 minutes'
  )
$$;
--> statement-breakpoint
CREATE FUNCTION app.operator_people(sid uuid, search text)
RETURNS TABLE(id uuid, email text, name text, operator boolean, memberships bigint, browsers bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.id, u.email, u.name, o.user_id IS NOT NULL,
    (SELECT count(*) FROM public.memberships m WHERE m.user_id = u.id),
    (SELECT count(*) FROM public.sessions s WHERE s.user_id = u.id AND s.expires_at > now())
  FROM public.users u LEFT JOIN public.instance_operators o ON o.user_id = u.id
  WHERE app.can_manage_people(sid) AND
    (strpos(u.email, lower(search)) > 0 OR strpos(lower(u.name), lower(search)) > 0)
  ORDER BY 4 DESC, u.email LIMIT 51
$$;
--> statement-breakpoint
CREATE FUNCTION app.operator_history(sid uuid)
RETURNS TABLE(actor text, target text, action text, occurred timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN e.actor_id IS NULL THEN 'Database administrator' ELSE coalesce(a.email, e.actor_id::text) END,
    coalesce(t.email, e.target_id::text), e.action, e.created_at
  FROM public.operator_events e LEFT JOIN public.users a ON a.id = e.actor_id
    LEFT JOIN public.users t ON t.id = e.target_id
  WHERE app.can_manage_people(sid) ORDER BY e.created_at DESC, e.id LIMIT 50
$$;
--> statement-breakpoint
CREATE FUNCTION app.manage_person(sid uuid, person uuid, operation text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT app.can_manage_people(sid) OR person = app.user_id() THEN RETURN false; END IF;
  -- Serialize changes and recheck the actor after waiting. Two operators cannot remove each other.
  LOCK TABLE public.instance_operators IN SHARE ROW EXCLUSIVE MODE;
  IF NOT app.can_manage_people(sid) THEN RETURN false; END IF;
  IF operation = 'grant' THEN
    INSERT INTO public.instance_operators(user_id)
      SELECT id FROM public.users WHERE id = person AND email_verified ON CONFLICT DO NOTHING;
    RETURN FOUND;
  ELSIF operation = 'revoke' THEN
    DELETE FROM public.instance_operators WHERE user_id = person;
    RETURN FOUND;
  ELSIF operation = 'signout' THEN
    DELETE FROM public.sessions WHERE user_id = person;
    IF NOT FOUND THEN RETURN false; END IF;
    INSERT INTO public.operator_events(actor_id, target_id, action) VALUES (app.user_id(), person, operation);
    RETURN true;
  END IF;
  RETURN false;
END
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.can_manage_people(uuid), app.operator_people(uuid,text),
  app.operator_history(uuid), app.manage_person(uuid,uuid,text) TO plank_app;
