CREATE TYPE "public"."page_column_type" AS ENUM('text', 'number', 'date', 'checkbox', 'select', 'person', 'link');--> statement-breakpoint
CREATE TABLE "page_columns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" "page_column_type" NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"position" text COLLATE "C" NOT NULL,
	CONSTRAINT "page_columns_name_length" CHECK (char_length("page_columns"."name") between 1 and 60),
	CONSTRAINT "page_columns_options_array" CHECK (jsonb_typeof("page_columns"."options") = 'array')
);
--> statement-breakpoint
ALTER TABLE "page_columns" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "page_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"cells" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" text COLLATE "C" NOT NULL,
	CONSTRAINT "page_rows_cells_object" CHECK (jsonb_typeof("page_rows"."cells") = 'object')
);
--> statement-breakpoint
ALTER TABLE "page_rows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "page_columns" ADD CONSTRAINT "page_columns_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_columns" ADD CONSTRAINT "page_columns_page_fk" FOREIGN KEY ("workspace_id","page_id") REFERENCES "public"."pages"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_rows" ADD CONSTRAINT "page_rows_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_rows" ADD CONSTRAINT "page_rows_page_fk" FOREIGN KEY ("workspace_id","page_id") REFERENCES "public"."pages"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_columns_page_idx" ON "page_columns" USING btree ("workspace_id","page_id","position");--> statement-breakpoint
CREATE INDEX "page_rows_page_idx" ON "page_rows" USING btree ("workspace_id","page_id","position");--> statement-breakpoint

-- A column keeps its page and type, and a row its page, so those cannot be updated.
GRANT SELECT, INSERT, DELETE, UPDATE (name, options, position) ON public.page_columns TO plank_app;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE, UPDATE (cells, position) ON public.page_rows TO plank_app;--> statement-breakpoint

-- The tables that the signed-in person may read, or may write in. Policies call this once for a whole query: asking
-- app.page_role about each of a thousand rows takes most of a second. The rules are the same as for pages, so board
-- guests, who have no active_role, may read current tables that are shared with them and write in none.
CREATE FUNCTION app.table_pages(writing boolean) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH own AS MATERIALIZED (
    SELECT b.id, app.board_role(b.id) AS role FROM public.boards b WHERE b.workspace_id = app.workspace_id()
  )
  SELECT p.id FROM public.pages p JOIN own ON own.id = p.board_id
  WHERE p.workspace_id = app.workspace_id() AND p.kind = 'table' AND own.role IS NOT NULL
    AND CASE WHEN (SELECT app.active_role()) IS NULL THEN NOT writing AND p.shared_with_guests AND p.archived_at IS NULL
      ELSE NOT writing OR own.role IN ('admin', 'member') END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION app.table_pages(boolean) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.table_pages(boolean) TO plank_app;--> statement-breakpoint

CREATE POLICY page_columns_select ON public.page_columns FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND page_id IN (SELECT app.table_pages(false)));--> statement-breakpoint
CREATE POLICY page_columns_insert ON public.page_columns FOR INSERT TO plank_app
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND page_id IN (SELECT app.table_pages(true)));--> statement-breakpoint
CREATE POLICY page_columns_update ON public.page_columns FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND page_id IN (SELECT app.table_pages(true)))
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND page_id IN (SELECT app.table_pages(true)));--> statement-breakpoint
CREATE POLICY page_columns_delete ON public.page_columns FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND page_id IN (SELECT app.table_pages(true)));--> statement-breakpoint
CREATE POLICY page_rows_select ON public.page_rows FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND page_id IN (SELECT app.table_pages(false)));--> statement-breakpoint
CREATE POLICY page_rows_insert ON public.page_rows FOR INSERT TO plank_app
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND page_id IN (SELECT app.table_pages(true)));--> statement-breakpoint
CREATE POLICY page_rows_update ON public.page_rows FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND page_id IN (SELECT app.table_pages(true)))
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND page_id IN (SELECT app.table_pages(true)));--> statement-breakpoint
CREATE POLICY page_rows_delete ON public.page_rows FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND page_id IN (SELECT app.table_pages(true)));
