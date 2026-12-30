import { expect, test } from "@playwright/test";
import { email, OPERATOR, run, shortcut, shot, signIn } from "./helpers";

// Keep this suite's operator logins in their own per-client email-code window.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "10.0.0.9" } });

test("a client joins just one board, manages tasks and loses access on removal", async ({ page, browser }) => {
  const slug = `project-${run}`;
  const address = `guest-${run}@client.test`;
  const board = `/w/${slug}/b/WEB`;
  await signIn(page, OPERATOR, "Olive Operator");
  await page.goto("/workspaces/new");
  await page.getByLabel("Client or team name").fill("Projects");
  await page.getByLabel("Address").fill(slug);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.getByRole("link", { name: "Create board" }).click();
  await page.getByLabel("Board name").fill("Website");
  await page.getByRole("button", { name: "Create board" }).click();
  await expect(page).toHaveURL(new RegExp(board + "$"));
  await page.goto(board + "/settings#access");
  await page.getByLabel("Email", { exact: true }).fill(address);
  await page.getByRole("button", { name: "Send invitation" }).click();
  const link = /(http\S+\/invite\/\S+)/.exec(await email(address, /invited to a board/))![1]!;
  const client = await browser.newPage();
  await signIn(client, address, "Chris Client");
  await client.goto(link);
  await client.getByRole("button", { name: "Join Website" }).click();
  await expect(client).toHaveURL(new RegExp(board + "$"));
  await expect(client.getByRole("link", { name: "Members" })).toHaveCount(0);
  const title = client.getByLabel("Task title");
  await shortcut(client, "c", title);
  await title.fill("Review the new homepage");
  await title.press("Enter");
  await expect(title).toHaveValue("");
  await expect(client.locator("[data-saving]")).toHaveCount(0);
  await client.locator("[data-task]", { hasText: "Review the new homepage" }).press("Enter");
  const panel = client.getByRole("dialog");
  await panel.getByRole("button", { name: "Assign", exact: true }).click();
  await client.getByRole("menuitemcheckbox", { name: "Chris Client" }).click();
  await client.keyboard.press("Escape");
  await panel.getByLabel("Due date", { exact: true }).fill("2020-02-03");
  await panel.getByLabel("Due date", { exact: true }).blur();
  await expect(client.locator("[data-saving]")).toHaveCount(0);
  await client.goto("/");
  await expect(client).toHaveURL(`/w/${slug}`);
  const mine = client.getByRole("region", { name: "My tasks" });
  await expect(mine.getByRole("button", { name: /Overdue.*1/ })).toBeVisible();
  await shot(client, "workspace-home");
  await client.setViewportSize({ width: 375, height: 812 });
  await mine.getByRole("button", { name: /Today/ }).click();
  await expect(mine.getByText("Nothing due today.")).toBeVisible();
  await mine.getByRole("button", { name: /Overdue/ }).click();
  await shot(client, "workspace-home-mobile");
  await mine.getByRole("link", { name: /Review the new homepage/ }).click();
  await expect(panel.getByLabel("Title")).toHaveValue("Review the new homepage");
  await client.goBack();
  await client.getByRole("region", { name: "My boards" }).getByRole("link", { name: /Website/ }).click();
  await expect(client.locator("[data-task]", { hasText: "Review the new homepage" })).toBeVisible();
  await page.reload();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: `Remove guest ${address}` }).click();
  await expect(page.getByText("Guest removed.")).toBeVisible();
  expect((await client.goto(board))?.status()).toBe(404);
  await client.close();
});

test("manage board guests from Members and convert on mobile", async ({ page, browser }) => {
  const slug = `directory-${run}`;
  const address = `directory-${run}@client.test`;
  await signIn(page, OPERATOR, "Olive Operator");
  await page.goto("/workspaces/new");
  await page.getByLabel("Client or team name").fill(slug);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(`/w/${slug}`);
  for (const name of ["Website", "Design"]) {
    await page.goto(`/w/${slug}/boards/new`);
    await page.getByLabel("Board name").fill(name);
    await page.getByRole("button", { name: "Create board" }).click();
    await page.waitForURL(/\/b\/[A-Z]+$/);
  }
  const members = `/w/${slug}/members`;
  await page.goto(members);
  await page.getByLabel("Invite to").selectOption({ label: "Website · WEB" });
  await page.getByLabel("Email", { exact: true }).fill(address);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("Guest · Website")).toBeVisible();
  const link = /(http\S+\/invite\/\S+)/.exec(await email(address, /invited to a board/))![1]!;
  const client = await browser.newPage();
  await signIn(client, address, "Casey Guest");
  await client.goto(link);
  await client.getByRole("button", { name: "Join Website" }).click();
  await expect(client).toHaveURL(`/w/${slug}/b/WEB`);
  await page.reload();
  await page.getByRole("button", { name: "Guests 1" }).click();
  await page.getByRole("button", { name: /Board access for Casey/ }).click();
  await page.getByRole("button", { name: "Add Casey Guest to Design" }).click();
  await expect(page.getByRole("button", { name: "Remove Casey Guest from Design" })).toBeVisible();
  await page.getByLabel("Search people").fill("design");
  await expect(page.getByText(address)).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Actions for Casey Guest" }).click();
  await page.getByRole("menuitem", { name: "Make member" }).click();
  await page.getByRole("button", { name: "Make member" }).click();
  await page.getByRole("button", { name: "Members 2" }).click();
  await expect(page.getByLabel("Role for Casey Guest")).toHaveValue("member");
  await client.goto(members);
  await expect(client.getByRole("heading", { name: "Members" })).toBeVisible();
  await client.close();
});

test("a stale tab cannot resend a revoked invitation for a same-named board", async ({ page }) => {
  const slug = `resend-${run}`;
  const address = `resend-${run}@client.test`;
  await signIn(page, OPERATOR, "Olive Operator");
  await page.goto("/workspaces/new");
  await page.getByLabel("Client or team name").fill(slug);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(`/w/${slug}`);
  for (const key of ["WEB", "SITE"]) {
    await page.goto(`/w/${slug}/boards/new`);
    await page.getByLabel("Board name").fill("Website");
    await page.locator("#key").fill(key);
    await page.getByRole("button", { name: "Create board" }).click();
    await expect(page).toHaveURL(`/w/${slug}/b/${key}`);
  }
  const members = `/w/${slug}/members`;
  await page.goto(members);
  for (const key of ["WEB", "SITE"]) {
    await page.getByLabel("Invite to").selectOption({ label: `Website · ${key}` });
    await page.getByLabel("Email", { exact: true }).fill(address);
    await page.getByRole("button", { name: "Send invitation", exact: true }).click();
    await expect(page.getByText(`Guest · Website · ${key}`)).toBeVisible();
  }
  const stale = await page.context().newPage();
  await stale.goto(members);
  const resend = stale.getByRole("button", { name: `Resend invitation for ${address} on Website · WEB` });
  await expect(resend).toBeVisible();
  await page.getByRole("button", { name: `Revoke invitation for ${address} on Website · WEB` }).click();
  await expect(page.getByText("Guest · Website · WEB")).toHaveCount(0);
  await resend.click();
  await expect(stale.getByText(/no longer pending/)).toBeVisible();
  await stale.close();
  await page.reload();
  await expect(page.getByText("Guest · Website · WEB")).toHaveCount(0);
  await page.getByRole("button", { name: `Resend invitation for ${address} on Website · SITE` }).click();
  await expect(page.getByLabel("Replacement invitation link")).toHaveValue(/\/invite\//);
});
