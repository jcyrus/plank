/** What an outside assistant, such as Claude, can be allowed to do. `offline_access` keeps it connected. */
export const ASSISTANT_SCOPES = ["offline_access", "tasks:read", "tasks:create", "tasks:edit", "tasks:comment", "memory:write"] as const;

/** The address people give their assistant. */
export const mcpAddress = (appUrl: string): string => `${appUrl}/api/mcp`;

/** Assistants only connect over HTTPS, or to the same computer during development. */
export function assistantsSupported(appUrl: string): boolean {
  const { protocol, hostname } = new URL(appUrl);
  return protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

/** Where an assistant sends people back to. Unlike its name, it cannot pretend about this. */
export function returnsTo(redirectUri: string): string {
  if (!URL.canParse(redirectUri)) return "an unknown address";
  const { protocol, host, hostname } = new URL(redirectUri);
  const local = !/^https?:$/.test(protocol) || ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  return local ? "an app on your computer" : host;
}

/** The name an assistant chose for itself, made safe to show. */
export function assistantName(name: string | null): string {
  return (name ?? "").replace(/\p{C}/gu, "").trim().slice(0, 60) || "Unnamed assistant";
}

export type PageQuery = Record<string, string | string[] | undefined>;

export function toSearchParams(query: PageQuery): URLSearchParams {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) for (const item of [value ?? []].flat()) params.append(name, item);
  return params;
}

/**
 * Where to go after signing in, if an assistant's request led here. The request starts again from the
 * beginning, so everything in it is checked again.
 */
export function resumeAuthorization(query: PageQuery): string | null {
  const params = toSearchParams(query);
  if (!params.has("sig") || !params.has("client_id")) return null;
  // Added by the first attempt. `prompt=login` and `max_age` have been met, and would ask again for ever.
  for (const name of ["sig", "exp", "ba_iat", "ba_pl", "ba_param", "max_age"]) params.delete(name);
  const prompts = (params.get("prompt") ?? "").split(" ").filter((prompt) => prompt && prompt !== "login");
  params.delete("prompt");
  if (prompts.length) params.set("prompt", prompts.join(" "));
  return `/api/auth/oauth2/authorize?${params}`;
}
