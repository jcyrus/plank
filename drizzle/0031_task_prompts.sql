CREATE TABLE "task_agent_prompts" (
	"workspace_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"content" text,
	"source" text,
	"task_title" text,
	"description_version" integer,
	"version" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease" uuid,
	"lease_until" timestamp with time zone,
	CONSTRAINT "task_agent_prompts_workspace_id_task_id_pk" PRIMARY KEY("workspace_id","task_id"),
	CONSTRAINT "prompt_length" CHECK (char_length("task_agent_prompts"."content") between 1 and 16000),
	CONSTRAINT "prompt_source" CHECK ("task_agent_prompts"."source" in ('manual','mcp','plank_ai'))
);
--> statement-breakpoint
ALTER TABLE "task_agent_prompts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_agent_prompts" ADD CONSTRAINT "task_agent_prompts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_agent_prompts" ADD CONSTRAINT "task_agent_prompts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_agent_prompts" ADD CONSTRAINT "task_agent_prompts_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_agent_prompts" ADD CONSTRAINT "task_agent_prompts_workspace_id_task_id_tasks_workspace_id_id_fk" FOREIGN KEY ("workspace_id","task_id") REFERENCES "public"."tasks"("workspace_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.task_agent_prompts TO plank_app;
CREATE POLICY prompt_access ON public.task_agent_prompts AS RESTRICTIVE TO plank_app
  USING (workspace_id = (SELECT app.workspace_id()) AND app.active_role() IS NOT NULL);
CREATE POLICY prompt_read ON public.task_agent_prompts FOR SELECT TO plank_app
  USING (app.task_role(task_id) IS NOT NULL);
CREATE POLICY prompt_write ON public.task_agent_prompts FOR ALL TO plank_app
  USING (app.task_role(task_id) IN ('member','admin') AND EXISTS (
    SELECT FROM public.tasks t WHERE t.id = task_id AND t.archived_at IS NULL
  ));
