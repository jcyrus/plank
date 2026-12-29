ALTER TABLE "workspaces" ADD COLUMN "assistant_writes" boolean DEFAULT false NOT NULL;--> statement-breakpoint
GRANT UPDATE (assistant_writes) ON public.workspaces TO plank_app;
