import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { email as readMail, nameIfAsked, run, shot, signIn } from "./helpers";
import { DATABASE, OPERATOR } from "./slot";

test("a bootstrapped operator can reach administration before and after creating a workspace", async ({ page, baseURL }) => {
  const address = `first-${run}@plank.test`;
  const output = execFileSync("pnpm", ["plank:bootstrap", "--email", address], {
    encoding: "utf8",
    env: {
      ...process.env,
      APP_URL: baseURL,
      MIGRATION_DATABASE_URL: `postgres://plank_owner:plank_owner@localhost:54329/${DATABASE}`,
    },
  });
  expect(output).toContain(`${baseURL}/operator`);
  await signIn(page, address, "First Operator");
  await page.getByRole("link", { name: "Instance administration" }).click();
  await expect(page.getByText("Instance operator", { exact: true })).toBeVisible();
  await expect(page.getByText(/Create your first workspace/)).toBeVisible();
  await expect(page.getByText("SMTP")).toBeVisible();
  await page.getByRole("link", { name: "Setup and diagnostics" }).click();
  await expect(page.getByRole("heading", { name: "Setup and diagnostics" })).toBeVisible();
  await shot(page, "operator-setup");
  await page.getByRole("button", { name: "Send test email" }).click();
  await expect(page.getByText(/provider accepted/)).toBeVisible();
  expect(await readMail(address, /Plank email test/)).toContain("instance setup");
  await page.getByRole("button", { name: "Test storage" }).click();
  await expect(page.getByText("Uploaded, read and deleted the test file.")).toBeVisible();
  await page.getByRole("link", { name: "Create workspace" }).click();
  await page.getByLabel("Client or team name").fill("First studio");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.getByRole("button", { name: "Your account" }).click();
  await page.getByRole("menuitem", { name: "Instance administration" }).click();
  await expect(page.getByRole("link", { name: /First studio admin/i })).toBeVisible();
  await shot(page, "operator");
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  const sidebar = page.locator("aside");
  expect(await sidebar.evaluate(node => node.scrollWidth <= node.clientWidth &&
    Array.from(node.children).every(child => child.scrollWidth <= child.clientWidth))).toBe(true);
  await shot(page, "operator-dark");
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(page.getByRole("heading", { name: "Instance administration" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await shot(page, "operator-mobile");
  await page.getByRole("button", { name: "Administration menu" }).click();
  await page.getByRole("link", { name: "AI usage and limits" }).click();
  await expect(page).toHaveURL(/\/operator\/ai$/);
  await page.getByRole("link", { name: "Instance administration" }).click();
  await page.getByRole("link", { name: /Your sign-in methods/ }).click();
  await expect(page).toHaveURL(/\/security\?from=operator$/);
});

test("only a recent passkey sign-in unlocks account management", async ({ page, browser }) => {
  await signIn(page, OPERATOR, "Olive Operator");
  await page.goto("/workspaces/new");
  await page.getByLabel("Client or team name").fill(`Access ${run}`);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.getByRole("link", { name: "Members" }).click();
  await page.getByText("Add a new member with a password").click();
  const email = `person-${run}@example.test`;
  await page.locator("#member-email").fill(email);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("details pre")).toBeVisible();
  const member = await browser.newPage();
  await signIn(member, email, "Member");
  await page.goto("/operator/people");
  await expect(page.getByText(email)).toHaveCount(0);
  await page.getByRole("link", { name: "Add a passkey" }).click();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: {
    protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true,
  } });
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByText("Passkey added.", { exact: true })).toBeVisible();
  await page.goto("/operator/people");
  await page.getByRole("button", { name: "Sign out to use a passkey" }).click();
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page.getByLabel("Find accounts")).toBeVisible();
  await shot(page, "operator-directory");
  await page.getByRole("link", { name: "All workspaces" }).click();
  await expect(page.getByLabel("Find workspaces")).toBeVisible();
  await expect(page.getByRole("link", { name: "All workspaces" })).toHaveAttribute("aria-current", "page");
  await shot(page, "operator-workspaces");
  await page.getByLabel("Find workspaces").fill(`access-${run}`);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/workspaces\?q=/);
  await page.locator("summary").filter({ hasText: "Edit workspace" }).click();
  await page.getByLabel("Workspace name").fill("Access team");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Access team" })).toBeVisible();
  await page.getByRole("link", { name: "Activity log" }).click();
  await expect(page.getByText(`Updated workspace · access-${run}`)).toBeVisible();
  await page.getByRole("link", { name: "People and operators" }).click();
  await page.getByLabel("Find accounts").fill(email);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/people\?q=/);
  const manage = page.getByRole("button", { name: `Manage ${email}` });
  await manage.click();
  await page.getByRole("button", { name: "Grant operator access" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Grant operator access" }).click();
  await page.getByRole("button", { name: "Grant operator access" }).click();
  await expect(page.getByText("Operator access updated. Browser sessions ended.")).toBeVisible();
  await member.goto("/operator");
  await expect(member).toHaveURL(/\/login/);
  await signIn(member, email, "Member");
  await member.goto("/operator");
  await expect(member.getByRole("heading", { name: "Instance administration" })).toBeVisible();
  await page.reload();
  await manage.click();
  await page.getByRole("button", { name: "End sessions" }).click();
  await page.getByRole("button", { name: "End all sessions" }).click();
  await expect(page.getByText("Browser sessions ended.", { exact: true })).toBeVisible();
  await member.reload();
  await expect(member).toHaveURL(/\/login/);
  await page.getByRole("button", { name: "Revoke operator access" }).click();
  await page.getByRole("button", { name: "Revoke operator access" }).click();
  await expect(page.getByText("Operator access updated. Browser sessions ended.")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Activity log" }).click();
  for (const action of ["Granted operator access", "Ended browser sessions", "Revoked operator access"]) {
    await expect(page.getByText(`${action} · ${email}`)).toBeVisible();
  }
  await shot(page, "operator-activity");
  await page.getByRole("link", { name: "People and operators" }).click();
  await expect(manage).toBeVisible();
  await member.close();
  await page.setViewportSize({ width: 375, height: 800 });
  await shot(page, "operator-people");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("owner setup links work once and recovery commands end access", async ({ page, baseURL }) => {
  const address = `setup-${run}@plank.test`;
  const cli = (...args: string[]) => execFileSync("pnpm", args, {
    encoding: "utf8", stdio: "pipe",
    env: {
      ...process.env,
      APP_URL: baseURL,
      AUTH_SECRET: "end-to-end-test-secret-end-to-end-test",
      MIGRATION_DATABASE_URL: `postgres://plank_owner:plank_owner@localhost:54329/${DATABASE}`,
      AUTH_DATABASE_URL: `postgres://plank_auth:plank_auth@localhost:54329/${DATABASE}`,
    },
  });
  const setup = () => cli("plank:bootstrap", "--email", address, "--setup-link");
  const link = setup().trim().split("\n").at(-1)!;
  expect(() => setup()).toThrow(/require a new address/);
  await page.goto(link);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await nameIfAsked(page, "Setup operator");
  await expect(page).toHaveURL(/\/operator\/setup$/);
  expect(cli("plank:operators", "list")).toContain(address);
  cli("plank:operators", "signout", "--email", address);
  await page.reload();
  await expect(page).toHaveURL(/\/login/);
  await page.goto(link);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("That code is wrong or has expired")).toBeVisible();
  cli("plank:operators", "revoke", "--email", address);
  expect(cli("plank:operators", "list")).not.toContain(address);
});
