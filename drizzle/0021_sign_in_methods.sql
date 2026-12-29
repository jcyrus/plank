CREATE TABLE "passkeys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text,
	"public_key" text NOT NULL,
	"credential_id" text NOT NULL,
	"counter" bigint NOT NULL,
	"device_type" text NOT NULL,
	"backed_up" boolean NOT NULL,
	"transports" text,
	"aaguid" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "passkeys_credential_id_unique" UNIQUE("credential_id")
);
--> statement-breakpoint
ALTER TABLE "passkeys" ADD CONSTRAINT "passkeys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "passkeys_user_id_idx" ON "passkeys" USING btree ("user_id");--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.passkeys TO plank_auth;
--> statement-breakpoint
-- Operators can vouch for a new address. Never attach a password to an existing identity.
CREATE FUNCTION app.create_password_member(address text, display_name text, member_role public.workspace_role, password_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  person uuid;
BEGIN
  IF NOT app.is_operator() OR app.active_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'operator and workspace admin required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO public.users (email, name, email_verified) VALUES (address, display_name, true)
    ON CONFLICT (email) DO NOTHING RETURNING id INTO person;
  IF person IS NULL THEN RETURN false; END IF;
  INSERT INTO public.accounts (user_id, account_id, provider_id, password)
    VALUES (person, person::text, 'credential', password_hash);
  INSERT INTO public.memberships (workspace_id, user_id, role)
    VALUES (app.workspace_id(), person, member_role);
  DELETE FROM public.invitations WHERE workspace_id = app.workspace_id() AND email = address
    AND board_id IS NULL AND accepted_at IS NULL;
  RETURN true;
END
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.create_password_member(text, text, public.workspace_role, text) TO plank_app;
