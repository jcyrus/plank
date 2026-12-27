import { expect, test } from "@playwright/test";
import { OPERATOR, run, shot, signIn } from "./helpers";

test.use({ extraHTTPHeaders: { "x-forwarded-for": "10.0.0.8" } });

test("settings retain drafts and keep navigation available through long lists", async ({ page }) => {
  test.setTimeout(120_000);
  const slug = `settings-${run}`;
  await signIn(page, OPERATOR, "Olive Operator");
  await page.goto("/workspaces/new");
  await page.getByLabel("Client or team name").fill("Studio");
  await page.getByLabel("Address").fill(slug);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name: "No boards yet" })).toBeVisible();
  await page.goto(`/w/${slug}/settings#labels`);
  const input = page.getByLabel("New label name");
  await expect(page.getByText("No labels yet.")).toBeVisible();
  await input.fill("Draft");
  await page.getByRole("tab", { name: "People" }).click();
  await expect(page.getByRole("tabpanel", { name: "People" })).toBeVisible();
  await page.goBack();
  await expect(input).toHaveValue("Draft");
  await page.reload();
  const actions = (name: string) => page.getByRole("button", { name: "Actions for " + name, exact: true });
  for (let i = 1; i <= 100; i++) {
    const name = i === 1 ? "x".repeat(40) : "Label " + i;
    await input.fill(name);
    await page.getByRole("button", { name: "Add label" }).click();
    await expect(actions(name)).toBeVisible();
  }
  for (const width of [1800, 1440, 768, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ colorScheme: width >= 1440 ? "light" : "dark", reducedMotion: "reduce" });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.getByRole("tab", { name: "Labels" })).toBeInViewport();
    if (width >= 768) await expect(page.getByRole("button", { name: /Switch workspace/ })).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `test-results/settings-${width}.png` });
  }
  await page.getByLabel("Search labels").fill("LABEL 100");
  await expect(actions("Label 99")).toBeHidden();
  await actions("Label 100").click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByLabel("Name of Label 100").fill("Label 100a");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await actions("Label 100a").click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete label" }).click();
  await expect(page.getByText("No matching labels.")).toBeVisible();
  await shot(page, "settings-search-empty");
});
