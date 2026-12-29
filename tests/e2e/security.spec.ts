import { expect, test } from "@playwright/test";
import { OPERATOR, run, signIn } from "./helpers";

test("a new member signs in directly with a generated password and switches to a passkey", async ({ page }) => {
  await signIn(page, OPERATOR, "Olive Operator");
  await page.goto("/workspaces/new");
  const slug = `keys-${run}`;
  await page.getByLabel("Client or team name").fill(slug);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.getByRole("link", { name: "Members" }).click();
  await page.getByText("Add a new member with a password").click();
  const email = `keys-${run}@example.test`;
  await page.locator("#member-email").fill(email);
  await page.getByRole("button", { name: "Create account" }).click();
  const details = await page.locator("details pre").innerText();
  const password = /Password: (\S+)/.exec(details)![1]!;
  await page.context().clearCookies();
  await page.goto(details.split("\n")[0]!);
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(`/w/${slug}`);

  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: {
    protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true,
  } });
  await page.goto("/security");
  await page.getByLabel("Current password").fill(password);
  await page.getByLabel("New password").fill("another password for this test");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password saved.")).toBeVisible();
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByText("Passkey added.", { exact: true })).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Remove password" }).click();
  await expect(page.getByText("Password removed.")).toBeVisible();
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page).toHaveURL(`/w/${slug}`);
  await page.goto("/security");
  await page.getByLabel("New password").fill("password after switching to a passkey");
  await page.getByRole("button", { name: "Set password" }).click();
  await expect(page.getByText("Password saved.")).toBeVisible();
  await expect(page.getByLabel("Current password")).toBeVisible();
});
