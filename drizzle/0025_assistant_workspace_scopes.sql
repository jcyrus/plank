ALTER TABLE "assistant_grants" ADD COLUMN "write_scopes" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
-- Preserve the single legacy write permission only where consent covered it.
UPDATE public.assistant_grants g SET write_scopes = ARRAY['tasks:create']
WHERE EXISTS (
  SELECT FROM public.oauth_consents c WHERE c.user_id = g.user_id AND c.client_id = g.client_id
    AND 'tasks:create' = ANY(c.scopes)
);
--> statement-breakpoint
-- Keep the older signature available while the previous deployment is serving requests.
-- Adding a workspace from Settings alone grants reads until the next OAuth approval.
CREATE FUNCTION app.connect_assistant(client text, chosen uuid[], approved text[]) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE granted_count integer;
BEGIN
  granted_count := app.connect_assistant(client, chosen);
  UPDATE public.assistant_grants g
  SET write_scopes = ARRAY(
    SELECT DISTINCT s FROM unnest(approved) AS s
    WHERE s IN ('tasks:create', 'tasks:edit', 'tasks:comment', 'memory:write')
  )
  WHERE g.user_id = app.user_id() AND g.client_id = client AND g.workspace_id = ANY(chosen);
  RETURN granted_count;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.connect_assistant(text, uuid[], text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.connect_assistant(text, uuid[], text[]) TO plank_app;
