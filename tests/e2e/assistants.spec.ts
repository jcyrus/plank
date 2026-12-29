import { createHash, randomBytes } from "node:crypto";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { email, OPERATOR, run, shot, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const slug = `mast-${run}`;
const other = `keel-${run}`;
const RETURN = "http://localhost:39999/callback";
const contexts: BrowserContext[] = [];
let admin: Page;
let member: Page;
let origin: string;
let clientId: string;
let accessToken: string;
let refreshToken: string;
const verifier = randomBytes(32).toString("base64url");

/** What an assistant opens in the browser to ask for access. */
function requestUrl(changes: Record<string, string> = {}): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: RETURN,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "from-the-assistant",
    scope: "offline_access tasks:read tasks:create",
    resource: `${origin}/api/mcp`,
    prompt: "consent",
    ...changes,
  });
  return `/api/auth/oauth2/authorize?${params}`;
}
const exchange = async (form: Record<string, string>) => {
  const response = await fetch(`${origin}/api/auth/oauth2/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: clientId, resource: `${origin}/api/mcp`, ...form }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, string> };
};
async function tool(name: string, args: object = {}, token = accessToken): Promise<{ status: number; text: string }> {
  const response = await fetch(`${origin}/api/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const body = await response.text();
  if (!response.ok) return { status: response.status, text: body };
  const reply = JSON.parse(/^data: (\{.*)$/m.exec(body)?.[1] ?? body) as { result: { content: { text: string }[] } };
  return { status: response.status, text: reply.result.content[0]!.text };
}
/** Presses a button that sends the browser back to the assistant, and returns what it was given. */
async function sentBack(page: Page, button: string): Promise<URLSearchParams> {
  await page.route(`${RETURN}**`, (route) => route.fulfill({ body: "Back in the assistant" }));
  await page.getByRole("button", { name: button, exact: true }).click();
  await page.waitForURL(`${RETURN}**`);
  return new URL(page.url()).searchParams;
}

test.beforeAll(async ({ browser, baseURL }) => {
  origin = baseURL!;
  const open = async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    contexts.push(context);
    return context.newPage();
  };
  [admin, member] = [await open(), await open()];
  await signIn(admin, OPERATOR, "Olive Operator");
  const address = `sailor-${run}@mast.test`;
  for (const [name, path] of [["Mast", slug], ["Keel", other]] as const) {
    await admin.goto("/workspaces/new");
    await admin.getByLabel("Client or team name").fill(name);
    await admin.getByLabel("Address").fill(path);
    await admin.getByRole("button", { name: "Create workspace" }).click();
    await expect(admin.getByRole("heading", { name: "No boards yet" })).toBeVisible();
    await admin.goto(`/w/${path}/members`);
    await admin.getByLabel("Email").fill(address);
    await admin.getByLabel("Role", { exact: true }).selectOption("member");
    await admin.getByRole("button", { name: "Send invitation" }).click();
    if (name === "Mast") await signIn(member, address, "Sal Sailor");
    await member.goto(/(http\S+\/invite\/\S+)/.exec(await email(address, /been invited/))![1]!);
    await member.getByRole("button", { name: `Join ${name}` }).click();
    await expect(member.getByRole("heading", { name: "No boards yet" })).toBeVisible();
  }
  await admin.goto(`/w/${slug}/boards/new`);
  await admin.getByLabel("Board name").fill("Website");
  await admin.getByLabel("Key").fill("WEB");
  await admin.getByRole("button", { name: "Create board" }).click();
  await expect(admin.getByRole("region", { name: "To do", exact: true })).toBeVisible();
});
test.afterAll(() => Promise.all(contexts.map((context) => context.close())));

test("assistants are off until an admin allows them", async () => {
  await member.goto(`/w/${slug}`);
  await member.getByRole("link", { name: "Assistants" }).click();
  await expect(member.getByRole("heading", { name: "Assistants are off in Mast" })).toBeVisible();
  await expect(member.getByRole("heading", { name: "Connect an assistant" })).toHaveCount(0);

  await admin.goto(`/w/${slug}/assistants`);
  await admin.getByRole("link", { name: "workspace settings" }).last().click();
  await admin.getByRole("switch", { name: /Allow outside assistants/ }).check();
  await expect(admin.locator("[data-saving]")).toHaveCount(0);
  await admin.reload();
  await expect(admin.getByRole("switch", { name: /Allow outside assistants/ })).toBeChecked();
  await shot(admin, "assistants-settings");

  await member.reload();
  await expect(member.getByText(`${origin}/api/mcp`, { exact: true })).toBeVisible();
  await member.getByRole("button", { name: "Terminal" }).click();
  await expect(member.getByText(`claude mcp add --transport http plank ${origin}/api/mcp`)).toBeVisible();
  await shot(member, "assistants-setup");
});

test("an assistant finds out how to connect, and introduces itself", async ({ request }) => {
  const refused = await request.post("/api/mcp", { data: {} });
  expect(refused.status()).toBe(401);
  const metadata = /resource_metadata="([^"]+)"/.exec(refused.headers()["www-authenticate"]!)![1]!;
  const resource = await (await request.get(metadata)).json();
  expect(resource).toMatchObject({ resource: `${origin}/api/mcp`, authorization_servers: [`${origin}/api/auth`] });
  const server = await (await request.get("/.well-known/oauth-authorization-server/api/auth")).json();
  expect(server).toMatchObject({ code_challenge_methods_supported: ["S256"], client_id_metadata_document_supported: true });
  // The approval page sends the browser to this address, so it must never be a script.
  for (const address of ["javascript:alert(1)", "JavaScript://localhost/%0Aalert(1)", "data:text/html,x", "file:///etc/hosts", "http://evil.test/cb"]) {
    for (const application_type of [undefined, "native"]) {
      const unsafe = await request.post(server.registration_endpoint, {
        data: { redirect_uris: [address], grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none", application_type },
      });
      expect(unsafe.status(), `${address} ${application_type}`).toBe(400);
    }
  }
  // As Gemini CLI does it, without saying that it is an app.
  const registered = await request.post(server.registration_endpoint, {
    data: { client_name: "Test Assistant", redirect_uris: [RETURN], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", scope: "" },
  });
  expect(registered.status()).toBe(201);
  clientId = (await registered.json()).client_id;
});

test("someone signs in, chooses a workspace and approves", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  contexts.push(context);
  const page = await context.newPage();
  await page.goto(requestUrl());
  await expect(page).toHaveURL(/\/login\?/);
  const address = `sailor-${run}@mast.test`;
  await page.getByLabel("Email").fill(address);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("8-digit code").fill(/code is (\d{8})/.exec(await email(address, /sign-in code/))![1]!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Connect Test Assistant to Plank?" })).toBeVisible();
  await expect(page.getByText("an app on your computer")).toBeVisible();
  // Nothing is chosen in advance, and Keel does not allow assistants.
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await expect(page.getByRole("checkbox", { name: "Mast" })).not.toBeChecked();
  await expect(page.getByText("Not allowed by an admin: Keel.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeDisabled();
  await page.getByRole("checkbox", { name: "Mast" }).check();
  await shot(page, "assistants-approve");
  const given = await sentBack(page, "Connect");
  expect(given.get("state")).toBe("from-the-assistant");

  const code = given.get("code")!;
  const issued = await exchange({ grant_type: "authorization_code", code, redirect_uri: RETURN, code_verifier: verifier });
  expect(issued.status).toBe(200);
  ({ access_token: accessToken, refresh_token: refreshToken } = issued.body as { access_token: string; refresh_token: string });
  expect(Buffer.from(accessToken.split(".")[1]!, "base64url").toString()).not.toContain("mast.test");
  // A code works once.
  expect((await exchange({ grant_type: "authorization_code", code, redirect_uri: RETURN, code_verifier: verifier })).status).toBe(400);
});

test("a task it creates appears on the board, and in the inbox of whoever it is for", async () => {
  // Connecting again, as the first token was withdrawn when its code was used twice.
  await member.goto(requestUrl());
  await expect(member.getByRole("checkbox", { name: "Mast" })).toBeChecked();
  const code = (await sentBack(member, "Connect")).get("code")!;
  const issued = await exchange({ grant_type: "authorization_code", code, redirect_uri: RETURN, code_verifier: verifier });
  ({ access_token: accessToken, refresh_token: refreshToken } = issued.body as { access_token: string; refresh_token: string });

  expect(JSON.parse((await tool("list_workspaces")).text)).toEqual({ workspaces: [{ slug, name: "Mast", role: "member" }] });
  expect((await tool("list_boards", { workspace: other })).text).toContain("cannot use that workspace");
  const made = await tool("create_task", { workspace: slug, board: "WEB", title: "Mend the sail", description: "Before **Friday**", priority: "high", assignees: ["Olive Operator"] });
  const { created, url } = JSON.parse(made.text) as { created: string; url: string };
  expect(created).toBe("WEB-1");
  await member.goto(url);
  await expect(member.getByRole("dialog").getByText("Before Friday")).toBeVisible();
  await admin.goto(`/w/${slug}/inbox`);
  await expect(admin.getByText("Sal Sailor assigned WEB-1 to you")).toBeVisible();
});

test("new writes require consent and admin opt-in", async () => {
  const target = { workspace: slug, key: "WEB-1" };
  expect(JSON.parse((await tool("get_task_context", target)).text).permissions.edit).toBe(false);
  await member.goto(requestUrl({ scope: "offline_access tasks:read tasks:create tasks:edit tasks:comment memory:write" }));
  await expect(member.getByText("Edit and move tasks as you")).toBeVisible();
  const code = (await sentBack(member, "Connect")).get("code")!;
  const issued = await exchange({ grant_type: "authorization_code", code, redirect_uri: RETURN, code_verifier: verifier });
  ({ access_token: accessToken, refresh_token: refreshToken } = issued.body as { access_token: string; refresh_token: string });
  expect((await tool("add_comment", { ...target, body: "Testing" })).text).toContain("enable assistant edits");
  await admin.goto(`/w/${slug}/settings#ai`);
  await admin.getByRole("switch", { name: /Allow assistants to edit/ }).check();
  await expect(admin.locator("[data-saving]")).toHaveCount(0);
  expect(JSON.parse((await tool("add_comment", { ...target, body: "Testing" })).text).commented).toBe(true);
});

test("it stays connected, and disconnecting stops it at once", async () => {
  const renewed = await exchange({ grant_type: "refresh_token", refresh_token: refreshToken });
  expect(renewed.status).toBe(200);
  ({ access_token: accessToken, refresh_token: refreshToken } = renewed.body as { access_token: string; refresh_token: string });
  expect((await tool("list_boards", { workspace: slug })).text).toContain("Website");

  await member.goto(`/w/${slug}/assistants`);
  await expect(member.getByText("Can use Mast")).toBeVisible();
  await expect(member.getByText(/Last used/)).toBeVisible();
  await shot(member, "assistants-connected");
  await member.setViewportSize({ width: 390, height: 800 });
  await member.emulateMedia({ colorScheme: "dark" });
  expect(await member.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(member, "assistants-connected-phone");
  await member.emulateMedia({ colorScheme: "light" });
  await member.setViewportSize({ width: 1280, height: 800 });
  await member.getByRole("button", { name: "Stop Test Assistant using Mast" }).click();
  await expect(member.getByText("Cannot use any workspace")).toBeVisible();
  expect((await tool("list_boards", { workspace: slug })).text).toContain("cannot use that workspace");
  await member.getByRole("button", { name: "Let Test Assistant use Mast" }).click();
  await expect(member.getByText("Can use Mast")).toBeVisible();

  // Re-adding from Settings gives this still-valid token read access only.
  const restored = { workspace: slug, key: "WEB-1" };
  expect(JSON.parse((await tool("get_task_context", restored)).text).permissions).toEqual({
    edit: false, comment: false, append_memory: false,
  });
  expect((await tool("add_comment", { ...restored, body: "No permission" })).text).toContain("Reconnect");

  await member.getByRole("button", { name: "Disconnect Test Assistant" }).click();
  await member.getByRole("button", { name: "Disconnect now" }).click();
  await expect(member.getByRole("heading", { name: "Connected" })).toHaveCount(0);
  // The access token is still within its 15 minutes.
  expect(JSON.parse((await tool("list_workspaces")).text)).toEqual({ workspaces: [] });
  expect((await tool("create_task", { workspace: slug, board: "WEB", title: "Too late" })).text).toContain("cannot use that workspace");
  expect((await exchange({ grant_type: "refresh_token", refresh_token: refreshToken })).status).toBe(400);
});

test("requests that are cancelled, altered or wrong give nothing", async () => {
  await member.goto(requestUrl());
  const approval = member.url();
  expect((await sentBack(member, "Cancel")).get("error")).toBe("access_denied");
  await member.goto(approval.replace("from-the-assistant", "from-someone-else"));
  await expect(member.getByRole("heading", { name: "This request has expired" })).toBeVisible();
  await member.goto(requestUrl({ redirect_uri: "https://evil.test/callback" }));
  await expect(member.getByRole("heading", { name: "That assistant could not connect" })).toBeVisible();
  const unprotected = await member.request.get(requestUrl({ code_challenge: "", code_challenge_method: "" }), { maxRedirects: 0 });
  expect(new URL(unprotected.headers()["location"]!).searchParams.get("error")).toBe("invalid_request");
  // Asking for a fresh sign-in must not go round in circles.
  await member.goto(requestUrl({ prompt: "login" }));
  await expect(member.getByRole("heading", { name: "Connect Test Assistant to Plank?" })).toBeVisible();
  for (const path of ["token", "oauth2/introspect", "oauth2/create-client", "oauth2/get-consents", "admin/oauth2/resources"]) {
    expect((await member.request.get(`/api/auth/${path}`)).status(), path).toBe(404);
    expect((await member.request.post(`/api/auth/${path}`, { data: {} })).status(), path).toBe(404);
  }
});
