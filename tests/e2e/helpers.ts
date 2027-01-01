import { expect, type Locator, type Page } from "@playwright/test";

export { OPERATOR } from "./slot";

const MAIL = "http://localhost:8026/api/v1";
export const run = Date.now();

const read = new Set<string>();

/** The newest email to an address with a matching subject, sent since the test began and not returned before. */
export async function email(to: string, subject: RegExp): Promise<string> {
  let text = "";
  await expect(async () => {
    const list = (await (await fetch(`${MAIL}/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json()) as {
      messages: { ID: string; Subject: string; Created: string }[];
    };
    const found = list.messages.find((m) => subject.test(m.Subject) && Date.parse(m.Created) >= run - 1000 && !read.has(m.ID));
    expect(found).toBeDefined();
    read.add(found!.ID);
    text = ((await (await fetch(`${MAIL}/message/${found!.ID}`)).json()) as { Text: string }).Text;
  }).toPass({ timeout: 10_000 });
  return text;
}
export const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png`, fullPage: true });

/** Presses a shortcut until it works: a page that has just loaded may not be listening yet. */
export async function shortcut(page: Page, key: string, opens: Locator): Promise<void> {
  await expect(async () => {
    if (!(await opens.isVisible())) await page.keyboard.press(key);
    await expect(opens).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
}

/** Waits until a board that has just loaded listens to keys. Before that, one pressed once is lost. */
export async function listening(page: Page): Promise<void> {
  const shortcuts = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await shortcut(page, "?", shortcuts);
  await page.keyboard.press("Escape");
  await expect(shortcuts).toHaveCount(0);
}

/** Signs in with an emailed code, adding a name on first visit. */
export async function signIn(page: Page, address: string, name: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(address);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByLabel("8-digit code")).toBeVisible();
  const code = /code is (\d{8})/.exec(await email(address, /sign-in code/))![1]!;
  await page.getByLabel("8-digit code").fill(code);
  await page.getByRole("button", { name: "Sign in" }).click();
  await nameIfAsked(page, name);
}

/** Only a person's first sign-in asks for a name, and test files can run in any order. */
export async function nameIfAsked(page: Page, name: string): Promise<void> {
  await page.waitForURL((url) => url.pathname !== "/login");
  if (new URL(page.url()).pathname === "/welcome") {
    await page.getByLabel("Your name").fill(name);
    await page.getByRole("button", { name: "Save name" }).click();
    await page.waitForURL((url) => url.pathname !== "/welcome");
  }
}
