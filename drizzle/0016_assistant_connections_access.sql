-- Sign-in records for outside assistants. Only plank_auth can use them; plank_app sees nothing.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.jwks, public.oauth_clients, public.oauth_resources, public.oauth_client_resources,
  public.oauth_refresh_tokens, public.oauth_access_tokens, public.oauth_consents, public.oauth_client_assertions
TO plank_auth;
