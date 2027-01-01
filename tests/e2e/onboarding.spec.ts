import { expect, test } from "@playwright/test";
import { email, nameIfAsked, OPERATOR, run, shot } from "./helpers";

const operator = OPERATOR;
const client = `client-${run}@acme.test`;

test("an operator creates a workspace, and a client joins, works within their role, and is removed", async ({
  page,
  browser,
}) => {
  // Sign in by typing the code.
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await shot(page, "login");
  await page.getByLabel("Email").fill(operator);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByLabel("8-digit code")).toBeVisible();
  const code = /code is (\d{8})/.exec(await email(operator, /sign-in code/))![1]!;
  await page.getByLabel("8-digit code").fill("00000000");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That code is wrong or has expired")).toBeVisible();
  await page.getByLabel("8-digit code").fill(code);
  await page.getByRole("button", { name: "Sign in" }).click();

  await nameIfAsked(page, "Olive Operator");

  // Two workspaces, so isolation is visible.
  for (const [index, name] of ["Acme Co", "Bravo"].entries()) {
    await page.goto("/workspaces/new");
    await page.getByLabel("Client or team name").fill(name);
    await page.getByTitle(index === 0 ? "Signal red" : "Kelp green").click();
    if (index === 0) await shot(page, "new-workspace");
    await page.getByRole("button", { name: "Create workspace" }).click();
    await expect(page.getByRole("heading", { name: "No boards yet" })).toBeVisible();
  }
  await page.getByRole("button", { name: /Switch workspace/ }).click();
  await shot(page, "switcher");
  await page.getByRole("menuitem", { name: "Acme Co" }).click();
  await expect(page).toHaveURL(/\/w\/acme-co$/);
  await page.getByRole("link", { name: "Members" }).click();

  // The only admin cannot step down.
  await page.getByLabel("Role for Olive Operator").selectOption("viewer");
  await expect(page.getByText("A workspace needs at least one admin")).toBeVisible();
  await expect(page.getByLabel("Role for Olive Operator")).toHaveValue("admin");

  await page.getByLabel("Email").fill(client);
  await page.getByLabel("Role", { exact: true }).selectOption("viewer");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(`Invitation sent to ${client}`)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Waiting to join" })).toBeVisible();
  await shot(page, "members-admin");

  // The client joins from the emailed link, signing in with the emailed button.
  const clientContext = await browser.newContext({ colorScheme: "dark", viewport: { width: 390, height: 800 } });
  const guest = await clientContext.newPage();
  const invitation = /(http\S+\/invite\/\S+)/.exec(await email(client, /been invited/))![1]!;
  await guest.goto(invitation);
  await shot(guest, "invite-mobile-dark");
  await guest.getByRole("link", { name: "Sign in to accept" }).click();
  await expect(guest.getByLabel("Email")).toHaveValue(client);
  await expect(guest).not.toHaveURL(/email=/);
  await guest.getByRole("button", { name: "Email me a code" }).click();
  await guest.goto(/(http\S+\/login#\S+)/.exec(await email(client, /sign-in code/))![1]!);
  await expect(guest).not.toHaveURL(/code=/);
  await guest.getByRole("button", { name: "Sign in" }).click();
  await guest.getByLabel("Your name").fill("Cleo Client");
  await guest.getByRole("button", { name: "Save name" }).click();
  // Signing in from the email still leads back to the invitation.
  await guest.getByRole("button", { name: "Join Acme Co" }).click();

  await expect(guest.getByText("Ask a workspace admin to create a board or give you access.")).toBeVisible();
  await guest.getByRole("button", { name: /^Menu/ }).click();
  await guest.getByRole("link", { name: "Members" }).click();

  // A viewer sees people, but no controls, no settings and no other client.
  await expect(guest.getByText("Olive Operator")).toBeVisible();
  await shot(guest, "members-viewer-mobile-dark");
  await expect(guest.getByRole("button", { name: /Remove|Send invitation/ })).toHaveCount(0);
  await guest.getByRole("button", { name: /^Menu/ }).click();
  await expect(guest.getByRole("link", { name: "Members" })).toBeVisible();
  await expect(guest.getByRole("link", { name: "Settings" })).toHaveCount(0);
  for (const path of ["/w/acme-co/settings", "/w/acme-co/boards/new", "/w/bravo/members", "/w/nowhere/members", "/workspaces/new", "/operator", "/operator/people", "/operator/activity", "/operator/workspaces", "/operator/setup", "/operator/ai"]) {
    const response = await guest.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(guest.getByText("Page not found")).toBeVisible();
  }
  await guest.goto(invitation);
  await expect(guest.getByText("This invitation is not valid")).toBeVisible();

  // Settings, then removal ends access at once.
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Workspace name").fill("Acme Corp");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Acme Corp/ })).toBeVisible();
  await shot(page, "settings");
  await page.getByRole("link", { name: "Members" }).click();
  await page.getByRole("button", { name: "Remove Cleo Client" }).click();
  await shot(page, "remove-dialog");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText("Cleo Client")).toHaveCount(0);
  expect((await guest.goto("/w/acme-co/members"))?.status()).toBe(404);

  // Sign out.
  await page.getByRole("button", { name: "Your account" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/w/acme-co/members");
  await expect(page).toHaveURL(/\/login/);
  await clientContext.close();
});

test("only the endpoints Plank uses are reachable", async ({ request }) => {
  for (const path of ["/api/auth/sign-up/email", "/api/auth/list-sessions", "/api/auth/get-session", "/api/auth/update-user"]) {
    expect((await request.get(path)).status(), path).toBe(404);
    expect((await request.post(path, { data: {} })).status(), path).toBe(404);
  }
  const health = await request.get("/api/health");
  expect(await health.json()).toEqual({ status: "ok" });
  expect(health.headers()["x-frame-options"]).toBe("DENY");
});
