CREATE TYPE "public"."page_kind" AS ENUM('doc', 'table');--> statement-breakpoint
CREATE TABLE "pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"board_id" uuid NOT NULL,
	"parent_id" uuid,
	"kind" "page_kind" DEFAULT 'doc' NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"position" text COLLATE "C" NOT NULL,
	"shared_with_guests" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pages_workspace_id_id_key" UNIQUE("workspace_id","id"),
	CONSTRAINT "pages_workspace_id_board_id_id_key" UNIQUE("workspace_id","board_id","id"),
	CONSTRAINT "pages_not_own_parent" CHECK ("pages"."parent_id" <> "pages"."id"),
	CONSTRAINT "pages_title_length" CHECK (char_length("pages"."title") between 1 and 200),
	CONSTRAINT "pages_body_length" CHECK (char_length("pages"."body") <= 100000),
	CONSTRAINT "pages_version_positive" CHECK ("pages"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "pages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_board_fk" FOREIGN KEY ("workspace_id","board_id") REFERENCES "public"."boards"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_parent_fk" FOREIGN KEY ("workspace_id","board_id","parent_id") REFERENCES "public"."pages"("workspace_id","board_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pages_parent_idx" ON "pages" USING btree ("workspace_id","board_id","parent_id","position");--> statement-breakpoint

-- A page never changes board or kind, so neither can be updated.
GRANT SELECT, INSERT, DELETE, UPDATE (parent_id, title, body, version, position, shared_with_guests, archived_at, updated_by, updated_at)
  ON public.pages TO plank_app;--> statement-breakpoint

-- Board guests hold the role 'member' on their board, which covers tasks only. They have no active_role, so every
-- policy below asks for one, and they get a single way in: reading current pages that someone shared.
CREATE POLICY pages_select ON public.pages FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) IS NOT NULL
    AND ((SELECT app.active_role()) IS NOT NULL OR (shared_with_guests AND archived_at IS NULL)));--> statement-breakpoint
CREATE POLICY pages_insert ON public.pages FOR INSERT TO plank_app
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL
    AND app.board_role(board_id) IN ('admin', 'member')
    AND created_by = (SELECT app.user_id()) AND updated_by = (SELECT app.user_id()));--> statement-breakpoint
CREATE POLICY pages_update ON public.pages FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL
    AND app.board_role(board_id) IN ('admin', 'member'))
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL
    AND app.board_role(board_id) IN ('admin', 'member'));--> statement-breakpoint
CREATE POLICY pages_delete ON public.pages FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND (SELECT app.active_role()) IS NOT NULL
    AND app.board_role(board_id) = 'admin');--> statement-breakpoint

-- What the signed-in person may do with a page. A guest can at most read one.
CREATE FUNCTION app.page_role(p uuid) RETURNS public.workspace_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN app.active_role() IS NOT NULL THEN app.board_role(x.board_id)
    WHEN x.shared_with_guests AND x.archived_at IS NULL AND app.board_role(x.board_id) IS NOT NULL
      THEN 'viewer'::public.workspace_role
  END
  FROM public.pages x WHERE x.workspace_id = app.workspace_id() AND x.id = p
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION app.page_role(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.page_role(uuid) TO plank_app;
