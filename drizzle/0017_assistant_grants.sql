CREATE TABLE "assistant_grants" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"window_start" timestamp with time zone DEFAULT now() NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	"created" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "assistant_grants_workspace_id_user_id_client_id_pk" PRIMARY KEY("workspace_id","user_id","client_id")
);
--> statement-breakpoint
ALTER TABLE "assistant_grants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "oauth_clients" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "assistants_allowed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "assistant_grants" ADD CONSTRAINT "assistant_grants_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_grants" ADD CONSTRAINT "assistant_grants_client_id_oauth_clients_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."oauth_clients"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_grants" ADD CONSTRAINT "assistant_grants_member_fk" FOREIGN KEY ("workspace_id","user_id") REFERENCES "public"."memberships"("workspace_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_grants_user_client_idx" ON "assistant_grants" USING btree ("user_id","client_id");--> statement-breakpoint
CREATE INDEX "assistant_grants_client_idx" ON "assistant_grants" USING btree ("client_id");--> statement-breakpoint

GRANT UPDATE (assistants_allowed) ON public.workspaces TO plank_app;--> statement-breakpoint

-- People see their own connections, in every workspace. Rows are added only by the functions below.
GRANT SELECT, DELETE ON public.assistant_grants TO plank_app;--> statement-breakpoint
CREATE POLICY assistant_grants_select ON public.assistant_grants FOR SELECT TO plank_app
  USING (user_id = (SELECT app.user_id()));--> statement-breakpoint
CREATE POLICY assistant_grants_delete ON public.assistant_grants FOR DELETE TO plank_app
  USING (user_id = (SELECT app.user_id()) AND workspace_id = (SELECT app.workspace_id()));--> statement-breakpoint

-- Lets an assistant use exactly the chosen workspaces, and returns how many it got: fewer if one is not allowed. The lock waits for an admin who is turning assistants off.
CREATE FUNCTION app.connect_assistant(client text, chosen uuid[]) RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.assistant_grants g
  WHERE g.user_id = app.user_id() AND g.client_id = client AND g.workspace_id <> ALL (chosen);
  INSERT INTO public.assistant_grants (workspace_id, user_id, client_id)
  SELECT m.workspace_id, m.user_id, client
  FROM public.memberships m JOIN public.workspaces w ON w.id = m.workspace_id
  WHERE m.user_id = app.user_id() AND m.workspace_id = ANY (chosen) AND w.assistants_allowed
  FOR SHARE OF w
  ON CONFLICT DO NOTHING;
  UPDATE public.oauth_clients c SET approved_at = now() WHERE c.client_id = client AND c.approved_at IS NULL;
  SELECT count(*)::integer FROM public.assistant_grants g
  JOIN public.workspaces w ON w.id = g.workspace_id AND w.assistants_allowed
  WHERE g.user_id = app.user_id() AND g.client_id = client;
$$;--> statement-breakpoint

-- Adds the active workspace to an assistant the person has already approved. False if that is not possible.
CREATE FUNCTION app.use_assistant_here(client text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.workspaces w WHERE w.id = app.workspace_id() AND w.assistants_allowed FOR SHARE;
  IF NOT FOUND OR app.active_role() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.oauth_consents c WHERE c.user_id = app.user_id() AND c.client_id = client
  ) THEN
    RETURN false;
  END IF;
  INSERT INTO public.assistant_grants (workspace_id, user_id, client_id)
  VALUES (app.workspace_id(), app.user_id(), client) ON CONFLICT DO NOTHING;
  RETURN true;
END
$$;--> statement-breakpoint

-- Ends the person's connection everywhere. Access tokens already issued stop working too, as every request needs a grant.
CREATE FUNCTION app.disconnect_assistant(client text) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.assistant_grants g WHERE g.user_id = app.user_id() AND g.client_id = client;
  DELETE FROM public.oauth_access_tokens t WHERE t.user_id = app.user_id() AND t.client_id = client;
  DELETE FROM public.oauth_refresh_tokens t WHERE t.user_id = app.user_id() AND t.client_id = client;
  DELETE FROM public.oauth_consents c WHERE c.user_id = app.user_id() AND c.client_id = client;
$$;--> statement-breakpoint

CREATE FUNCTION app.my_assistants()
RETURNS TABLE (client_id text, name text, redirect_uris text[], last_used_at timestamptz, workspaces text[], here boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.client_id, c.name, c.redirect_uris, max(g.last_used_at),
    coalesce(array_agg(w.name ORDER BY lower(w.name)) FILTER (WHERE w.id IS NOT NULL), '{}'),
    coalesce(bool_or(g.workspace_id = app.workspace_id()), false)
  FROM public.oauth_clients c
  LEFT JOIN public.assistant_grants g ON g.client_id = c.client_id AND g.user_id = app.user_id()
  LEFT JOIN public.workspaces w ON w.id = g.workspace_id
  WHERE EXISTS (SELECT 1 FROM public.oauth_consents o WHERE o.client_id = c.client_id AND o.user_id = app.user_id())
  GROUP BY c.id ORDER BY lower(c.name), c.client_id
$$;--> statement-breakpoint

-- Counts a request against a limit of 60 a minute, 20 of them creating. NULL if the assistant may not use the workspace.
CREATE FUNCTION app.count_assistant_call(client text, workspace_slug text, creating boolean) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.assistant_grants g SET
    window_start = CASE WHEN g.window_start > now() - interval '1 minute' THEN g.window_start ELSE now() END,
    calls = CASE WHEN g.window_start > now() - interval '1 minute' THEN g.calls ELSE 0 END + 1,
    created = CASE WHEN g.window_start > now() - interval '1 minute' THEN g.created ELSE 0 END + creating::integer,
    last_used_at = now()
  FROM public.workspaces w
  WHERE w.id = g.workspace_id AND w.slug = workspace_slug AND w.assistants_allowed
    AND g.user_id = app.user_id() AND g.client_id = client
  RETURNING g.calls <= 60 AND (NOT creating OR g.created <= 20)
$$;--> statement-breakpoint

-- Turning assistants off removes their access for good, so turning them on again brings nothing back unasked.
CREATE FUNCTION app.forget_assistants() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.assistant_grants g WHERE g.workspace_id = NEW.id;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER forget_assistants AFTER UPDATE OF assistants_allowed ON public.workspaces
FOR EACH ROW WHEN (OLD.assistants_allowed AND NOT NEW.assistants_allowed) EXECUTE FUNCTION app.forget_assistants();--> statement-breakpoint

-- Anyone on the internet can introduce an assistant, so those nobody approved within a day are forgotten. Approved ones
-- are kept after disconnecting, because the assistant remembers its ID and may be connected again.
CREATE FUNCTION app.expire_assistants() RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.oauth_client_assertions a WHERE a.expires_at < now();
  DELETE FROM public.oauth_access_tokens t WHERE t.expires_at < now();
  DELETE FROM public.oauth_refresh_tokens t WHERE t.expires_at < now();
  DELETE FROM public.oauth_clients c
  WHERE c.approved_at IS NULL AND c.created_at < now() - interval '1 day'
    AND NOT EXISTS (SELECT 1 FROM public.oauth_consents o WHERE o.client_id = c.client_id);
$$;--> statement-breakpoint

REVOKE EXECUTE ON FUNCTION
  app.connect_assistant(text, uuid[]), app.use_assistant_here(text), app.disconnect_assistant(text), app.my_assistants(),
  app.count_assistant_call(text, text, boolean), app.forget_assistants(), app.expire_assistants()
FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION
  app.connect_assistant(text, uuid[]), app.use_assistant_here(text), app.disconnect_assistant(text), app.my_assistants(),
  app.count_assistant_call(text, text, boolean)
TO plank_app;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.expire_assistants() TO plank_worker;
