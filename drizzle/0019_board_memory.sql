CREATE TABLE "board_memories" (
	"workspace_id" uuid NOT NULL,
	"board_id" uuid NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "board_memories_workspace_id_board_id_pk" PRIMARY KEY("workspace_id","board_id"),
	CONSTRAINT "board_memories_content_length" CHECK (char_length("board_memories"."content") <= 10000),
	CONSTRAINT "board_memories_version_positive" CHECK ("board_memories"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "board_memories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "board_memories" ADD CONSTRAINT "board_memories_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_memories" ADD CONSTRAINT "board_memories_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_memories" ADD CONSTRAINT "board_memories_board_fk" FOREIGN KEY ("workspace_id","board_id") REFERENCES "public"."boards"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (content, version, updated_at, updated_by), DELETE ON public.board_memories TO plank_app;--> statement-breakpoint
CREATE POLICY board_memories_select ON public.board_memories FOR SELECT TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) IS NOT NULL);--> statement-breakpoint
CREATE POLICY board_memories_insert ON public.board_memories FOR INSERT TO plank_app
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) IN ('admin', 'member') AND updated_by = (SELECT app.user_id()));--> statement-breakpoint
CREATE POLICY board_memories_update ON public.board_memories FOR UPDATE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) IN ('admin', 'member'))
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) IN ('admin', 'member') AND updated_by = (SELECT app.user_id()));--> statement-breakpoint
CREATE POLICY board_memories_delete ON public.board_memories FOR DELETE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.board_role(board_id) IN ('admin', 'member'));
