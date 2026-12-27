CREATE TABLE "ai_settings" (
	"singleton" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"instance_tokens" bigint NOT NULL,
	"person_tokens" bigint NOT NULL,
	"input_price" numeric(10, 4),
	"output_price" numeric(10, 4),
	CONSTRAINT "ai_settings_singleton_check" CHECK ("ai_settings"."singleton"),
	CONSTRAINT "ai_settings_limits_check" CHECK ("ai_settings"."person_tokens" > 0 and "ai_settings"."instance_tokens" >= "ai_settings"."person_tokens")
);
--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"source" text NOT NULL,
	"label" text NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	"reserved_tokens" bigint DEFAULT 0 NOT NULL,
	"cards" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ai_usage_workspace_id_user_id_day_source_label_pk" PRIMARY KEY("workspace_id","user_id","day","source","label"),
	CONSTRAINT "ai_usage_source_check" CHECK ("ai_usage"."source" in ('chat', 'assistant'))
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "chat_allowed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_day_user_idx" ON "ai_usage" USING btree ("day","user_id");--> statement-breakpoint

GRANT UPDATE (chat_allowed) ON public.workspaces TO plank_app;--> statement-breakpoint

-- People see their own use, in every workspace. Nobody writes it directly, and only the functions below read the limits.
GRANT SELECT ON public.ai_usage TO plank_app;--> statement-breakpoint
CREATE POLICY ai_usage_select ON public.ai_usage FOR SELECT TO plank_app
  USING (user_id = (SELECT app.user_id()));--> statement-breakpoint

CREATE FUNCTION app.ai_month() RETURNS date
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT date_trunc('month', now() AT TIME ZONE 'utc')::date
$$;--> statement-breakpoint

CREATE FUNCTION app.assistant_label(name text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(nullif(left(btrim(name), 60), ''), 'Unnamed assistant')
$$;--> statement-breakpoint

-- Holds tokens for a chat request before it is sent. The lock on the limits makes requests take turns, so several at
-- once cannot pass them. The verdict is ok, off, person or instance; the last two say whose limit has too little left.
CREATE FUNCTION app.reserve_ai_tokens(model text, amount bigint, OUT verdict text, OUT on_day date)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  limits public.ai_settings;
  by_person bigint;
  by_all bigint;
BEGIN
  on_day := (now() AT TIME ZONE 'utc')::date;
  IF amount IS NULL OR amount <= 0 THEN
    RAISE EXCEPTION 'The amount must be positive';
  END IF;
  SELECT * INTO limits FROM public.ai_settings FOR UPDATE;
  IF NOT FOUND OR app.active_role() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.workspaces w WHERE w.id = app.workspace_id() AND w.chat_allowed
  ) THEN
    verdict := 'off';
    RETURN;
  END IF;
  SELECT coalesce(sum(u.input_tokens + u.output_tokens + u.reserved_tokens), 0),
    coalesce(sum(u.input_tokens + u.output_tokens + u.reserved_tokens) FILTER (WHERE u.user_id = app.user_id()), 0)
  INTO by_all, by_person
  FROM public.ai_usage u WHERE u.day >= app.ai_month();
  verdict := CASE
    WHEN by_person + amount > limits.person_tokens THEN 'person'
    WHEN by_all + amount > limits.instance_tokens THEN 'instance'
    ELSE 'ok'
  END;
  IF verdict = 'ok' THEN
    INSERT INTO public.ai_usage AS u (workspace_id, user_id, day, source, label, requests, reserved_tokens)
    VALUES (app.workspace_id(), app.user_id(), on_day, 'chat', model, 1, amount)
    ON CONFLICT (workspace_id, user_id, day, source, label)
    DO UPDATE SET requests = u.requests + 1, reserved_tokens = u.reserved_tokens + amount;
  END IF;
END
$$;--> statement-breakpoint

-- Replaces what was held with what was used. Impossible figures change nothing, so the hold stays. Takes the workspace, as the person may have left it meanwhile.
CREATE FUNCTION app.settle_ai_tokens(workspace uuid, on_day date, model text, amount bigint, input bigint, output bigint, did_fail boolean)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.ai_usage u SET
    reserved_tokens = u.reserved_tokens - amount,
    input_tokens = u.input_tokens + input,
    output_tokens = u.output_tokens + output,
    failed = u.failed + did_fail::integer
  WHERE u.workspace_id = workspace AND u.user_id = app.user_id() AND u.day = on_day AND u.source = 'chat' AND u.label = model
    AND amount BETWEEN 1 AND u.reserved_tokens AND input >= 0 AND output >= 0
$$;--> statement-breakpoint

-- Counts a task created in the active workspace, from a chat or by an outside assistant.
CREATE FUNCTION app.count_ai_card(from_source text, from_label text) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.ai_usage AS u (workspace_id, user_id, day, source, label, cards)
  SELECT app.workspace_id(), app.user_id(), (now() AT TIME ZONE 'utc')::date, from_source, CASE from_source
    WHEN 'assistant' THEN (SELECT app.assistant_label(c.name) FROM public.oauth_clients c WHERE c.client_id = from_label)
    ELSE from_label END, 1
  WHERE app.active_role() IS NOT NULL
  ON CONFLICT (workspace_id, user_id, day, source, label) DO UPDATE SET cards = u.cards + 1
$$;--> statement-breakpoint

-- The person's share of their monthly allowance across all workspaces, and what they created.
CREATE FUNCTION app.my_ai_allowance(OUT ready boolean, OUT percent integer, OUT instance_full boolean, OUT chat_cards integer, OUT assistant_cards integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH used AS (
    SELECT coalesce(sum(u.input_tokens + u.output_tokens + u.reserved_tokens), 0) AS by_all,
      coalesce(sum(u.input_tokens + u.output_tokens + u.reserved_tokens) FILTER (WHERE u.user_id = app.user_id()), 0) AS by_person,
      coalesce(sum(u.cards) FILTER (WHERE u.user_id = app.user_id() AND u.source = 'chat'), 0)::integer AS chat,
      coalesce(sum(u.cards) FILTER (WHERE u.user_id = app.user_id() AND u.source = 'assistant'), 0)::integer AS assistant
    FROM public.ai_usage u WHERE u.day >= app.ai_month()
  )
  SELECT s.singleton IS NOT NULL, least(coalesce(floor(used.by_person * 100 / s.person_tokens), 0), 100)::integer,
    coalesce(used.by_all >= s.instance_tokens, false), used.chat, used.assistant
  FROM used LEFT JOIN public.ai_settings s ON true
$$;--> statement-breakpoint

-- ---- For operators. Names and totals only: they gain no access to any workspace. ----

CREATE FUNCTION app.ai_limits() RETURNS SETOF public.ai_settings
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT * FROM public.ai_settings WHERE app.is_operator()
$$;--> statement-breakpoint

CREATE FUNCTION app.set_ai_limits(instance bigint, person bigint, price_in numeric, price_out numeric) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT app.is_operator() THEN
    RAISE EXCEPTION 'Only operators can change AI limits' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.ai_settings (instance_tokens, person_tokens, input_price, output_price)
  VALUES (instance, person, price_in, price_out)
  ON CONFLICT ("singleton") DO UPDATE SET instance_tokens = instance, person_tokens = person, input_price = price_in, output_price = price_out;
END
$$;--> statement-breakpoint

CREATE FUNCTION app.ai_report()
RETURNS TABLE (workspace_id uuid, workspace_name text, user_id uuid, user_name text, day date, source text, label text,
  requests integer, failed integer, input_tokens bigint, output_tokens bigint, reserved_tokens bigint, cards integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.workspace_id, w.name, u.user_id, p.name, u.day, u.source, u.label,
    u.requests, u.failed, u.input_tokens, u.output_tokens, u.reserved_tokens, u.cards
  FROM public.ai_usage u JOIN public.workspaces w ON w.id = u.workspace_id JOIN public.users p ON p.id = u.user_id
  WHERE app.is_operator() AND u.day >= app.ai_month()
$$;--> statement-breakpoint

-- ---- Outside assistants: as before, and now also counted in ai_usage ----

CREATE OR REPLACE FUNCTION app.count_assistant_call(client text, workspace_slug text, creating boolean) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  WITH counted AS (
    UPDATE public.assistant_grants g SET
      window_start = CASE WHEN g.window_start > now() - interval '1 minute' THEN g.window_start ELSE now() END,
      calls = CASE WHEN g.window_start > now() - interval '1 minute' THEN g.calls ELSE 0 END + 1,
      created = CASE WHEN g.window_start > now() - interval '1 minute' THEN g.created ELSE 0 END + creating::integer,
      last_used_at = now()
    FROM public.workspaces w
    WHERE w.id = g.workspace_id AND w.slug = workspace_slug AND w.assistants_allowed
      AND g.user_id = app.user_id() AND g.client_id = client
    RETURNING g.workspace_id, g.user_id, g.calls <= 60 AND (NOT creating OR g.created <= 20) AS within
  ), noted AS (
    INSERT INTO public.ai_usage AS u (workspace_id, user_id, day, source, label, requests)
    SELECT counted.workspace_id, counted.user_id, (now() AT TIME ZONE 'utc')::date, 'assistant', app.assistant_label(c.name), 1
    FROM counted JOIN public.oauth_clients c ON c.client_id = client
    WHERE counted.within
    ON CONFLICT (workspace_id, user_id, day, source, label) DO UPDATE SET requests = u.requests + 1
  )
  SELECT within FROM counted
$$;--> statement-breakpoint

REVOKE EXECUTE ON FUNCTION
  app.ai_month(), app.assistant_label(text), app.reserve_ai_tokens(text, bigint),
  app.settle_ai_tokens(uuid, date, text, bigint, bigint, bigint, boolean), app.count_ai_card(text, text),
  app.my_ai_allowance(), app.ai_limits(), app.set_ai_limits(bigint, bigint, numeric, numeric), app.ai_report()
FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION
  app.reserve_ai_tokens(text, bigint),
  app.settle_ai_tokens(uuid, date, text, bigint, bigint, bigint, boolean), app.count_ai_card(text, text),
  app.my_ai_allowance(), app.ai_limits(), app.set_ai_limits(bigint, bigint, numeric, numeric), app.ai_report()
TO plank_app;
