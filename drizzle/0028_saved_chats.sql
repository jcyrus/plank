CREATE TABLE "chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"text" text NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"complete" boolean DEFAULT true NOT NULL,
	"from_content" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_messages_seq_key" UNIQUE("workspace_id","chat_id","seq"),
	CONSTRAINT "chat_messages_seq_positive" CHECK ("chat_messages"."seq" >= 1),
	CONSTRAINT "chat_messages_text_length" CHECK (char_length("chat_messages"."text") <= 100000),
	CONSTRAINT "chat_messages_sources_array" CHECK (jsonb_typeof("chat_messages"."sources") = 'array')
);
--> statement-breakpoint
ALTER TABLE "chat_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "chats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"board_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"drafts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"memory" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chats_workspace_id_id_key" UNIQUE("workspace_id","id"),
	CONSTRAINT "chats_title_length" CHECK (char_length("chats"."title") between 1 and 100),
	CONSTRAINT "chats_drafts_array" CHECK (jsonb_typeof("chats"."drafts") = 'array'),
	CONSTRAINT "chats_memory_array" CHECK (jsonb_typeof("chats"."memory") = 'array')
);
--> statement-breakpoint
ALTER TABLE "chats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "chat_reads_content" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_chat_fk" FOREIGN KEY ("workspace_id","chat_id") REFERENCES "public"."chats"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chats" ADD CONSTRAINT "chats_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chats" ADD CONSTRAINT "chats_board_fk" FOREIGN KEY ("workspace_id","board_id") REFERENCES "public"."boards"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chats" ADD CONSTRAINT "chats_member_fk" FOREIGN KEY ("workspace_id","user_id") REFERENCES "public"."memberships"("workspace_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chats_mine_idx" ON "chats" USING btree ("workspace_id","user_id","board_id","updated_at");--> statement-breakpoint

GRANT UPDATE (chat_reads_content) ON public.workspaces TO plank_app;--> statement-breakpoint
-- A chat never changes owner or board, nor a message its chat or place.
GRANT SELECT, INSERT, DELETE, UPDATE (title, drafts, memory, updated_at) ON public.chats TO plank_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (text, sources, complete, from_content) ON public.chat_messages TO plank_app;--> statement-breakpoint

-- The boards a member can open, asked once per query. Empty for guests, who have no active_role and no chats.
CREATE FUNCTION app.chat_boards() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT b.id FROM public.boards b
  WHERE b.workspace_id = app.workspace_id() AND app.active_role() IS NOT NULL AND app.board_role(b.id) IS NOT NULL
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION app.chat_boards() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.chat_boards() TO plank_app;--> statement-breakpoint

-- Only the person who had a chat can see it: not their colleagues, a workspace admin or an operator.
CREATE POLICY chats_own ON public.chats TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND user_id = (SELECT app.user_id()) AND board_id IN (SELECT app.chat_boards()))
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND user_id = (SELECT app.user_id()) AND board_id IN (SELECT app.chat_boards()));--> statement-breakpoint
-- The policy above applies to this subquery too.
CREATE POLICY chat_messages_own ON public.chat_messages TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND chat_id IN (SELECT c.id FROM public.chats c))
  WITH CHECK (workspace_id = (SELECT app.workspace_id()) AND chat_id IN (SELECT c.id FROM public.chats c));
