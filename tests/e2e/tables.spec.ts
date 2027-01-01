import { type Browser, expect, type Page, test } from "@playwright/test";
import { email, OPERATOR, run, shot, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });
// Keep this suite's sign-ins in their own per-client email-code window.
const extraHTTPHeaders = { "x-forwarded-for": "10.0.0.27" };

const slug = `tables-${run}`;
const board = `/w/${slug}/b/WEB`;
let admin: Page;
let address: string;
const open = async (browser: Browser) => (await browser.newContext({ extraHTTPHeaders })).newPage();
const cell = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const firstColumn = (page: Page) => page.locator("tbody tr td:first-child");

async function addColumn(name: string, type: string, choices: string[] = []): Promise<void> {
  await admin.getByRole("button", { name: "Add column", exact: true }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Type").selectOption(type);
  for (const [index, choice] of choices.entries()) {
    // Enter in the last choice starts the next.
    if (index === 0) await dialog.getByRole("button", { name: "Add choice" }).click();
    await dialog.getByRole("textbox", { name: `Choice ${index + 1}` }).fill(choice);
    if (index < choices.length - 1) await admin.keyboard.press("Enter");
  }
  await dialog.getByRole("button", { name: "Add column" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(admin.getByRole("button", { name: `${name}, column options` })).toBeVisible();
}
async function addRow(name: string): Promise<void> {
  await admin.getByRole("button", { name: "Add row", exact: true }).click();
  const field = admin.getByRole("textbox", { name: "Name of untitled row" });
  await expect(field).toBeFocused();
  await field.fill(name);
  await admin.keyboard.press("Enter");
  await expect(cell(admin, `Name of ${name}: ${name}`)).toBeFocused();
}

test.beforeAll(async ({ browser }) => {
  admin = await open(browser);
  await signIn(admin, OPERATOR, "Olive Operator");
  await admin.goto("/workspaces/new");
  await admin.getByLabel("Client or team name").fill("Tables");
  await admin.getByLabel("Address").fill(slug);
  await admin.getByRole("button", { name: "Create workspace" }).click();
  await admin.getByRole("link", { name: "Create board" }).click();
  await admin.getByLabel("Board name").fill("Website");
  await admin.getByRole("button", { name: "Create board" }).click();
  await expect(admin).toHaveURL(new RegExp(`${board}$`));
});

test("a table is built with typed columns and survives a reload", async () => {
  await admin.goto(`${board}/docs`);
  await admin.getByRole("button", { name: /^Table/ }).click();
  const title = admin.getByLabel("Table title");
  await expect(title).toBeFocused();
  await title.fill("Accounts");
  await admin.keyboard.press("Enter");
  await expect(admin.getByRole("heading", { name: "Accounts", level: 1 })).toBeVisible();
  await expect(admin.getByText("No rows yet.")).toBeVisible();
  address = new URL(admin.url()).pathname;

  await addColumn("Seats", "number");
  await addColumn("Plan", "select", ["Free", "Team"]);
  await addColumn("Renews", "date");
  await addColumn("Owner", "person");
  await addColumn("Paid", "checkbox");
  await addColumn("Site", "link");
  await addRow("Zeta");
  await addRow("Alpha");

  await cell(admin, "Seats of Zeta: empty").click();
  await admin.getByRole("textbox", { name: "Seats of Zeta" }).fill("12");
  await admin.keyboard.press("Enter");
  await expect(cell(admin, "Seats of Zeta: 12")).toBeFocused();
  await cell(admin, "Seats of Alpha: empty").click();
  // Leaving the cell saves as well.
  await admin.getByRole("textbox", { name: "Seats of Alpha" }).fill("9");
  await admin.getByRole("heading", { name: "Accounts" }).click();
  await cell(admin, "Plan of Zeta: empty").click();
  await admin.getByRole("menuitemradio", { name: "Team" }).click();
  await cell(admin, "Renews of Zeta: empty").click();
  await admin.getByLabel("Renews of Zeta").fill("2027-03-01");
  await admin.keyboard.press("Enter");
  await cell(admin, "Owner of Zeta: empty").click();
  await admin.getByRole("menuitemradio", { name: "Olive Operator" }).click();
  await admin.getByRole("checkbox", { name: "Paid of Zeta" }).click();
  await cell(admin, "Site of Zeta: empty").click();
  await admin.getByRole("textbox", { name: "Site of Zeta" }).fill("zeta.test/login");
  await admin.keyboard.press("Enter");
  await expect(admin.getByRole("link", { name: "zeta.test/login" })).toHaveAttribute("href", "https://zeta.test/login");

  await expect(cell(admin, "Owner of Zeta: Olive Operator")).toBeVisible();
  await expect(admin.locator("[data-saving]")).toHaveCount(0);
  await expect.poll(async () => {
    await admin.reload();
    return admin.getByRole("row", { name: /Zeta/ }).innerText();
  }).toMatch(/Zeta\s+12\s+Team\s+1 Mar 2027\s+Olive Operator\s+zeta\.test\/login/);
  await expect(title).toHaveCount(0);
  await expect(admin.getByRole("checkbox", { name: "Paid of Zeta" })).toBeChecked();
  await expect(cell(admin, "Seats of Alpha: 9")).toBeVisible();
  await shot(admin, "table");
});

test("cells work from the keyboard, and bad values are not kept", async () => {
  await cell(admin, "Name of Zeta: Zeta").focus();
  await admin.keyboard.press("ArrowRight");
  await expect(cell(admin, "Seats of Zeta: 12")).toBeFocused();
  await admin.keyboard.press("ArrowDown");
  await expect(cell(admin, "Seats of Alpha: 9")).toBeFocused();
  await admin.keyboard.press("F2");
  const seats = admin.getByRole("textbox", { name: "Seats of Alpha" });
  await expect(seats).toBeFocused();
  await seats.fill("nine");
  await admin.keyboard.press("Enter");
  // Still there, to be put right.
  await expect(seats).toBeFocused();
  await admin.keyboard.press("Escape");
  await expect(cell(admin, "Seats of Alpha: 9")).toBeFocused();
  await admin.keyboard.press("Enter");
  await seats.fill("nine");
  await admin.getByRole("heading", { name: "Accounts" }).click();
  await expect(admin.getByText("“nine” was not saved.")).toBeVisible();
  await expect(cell(admin, "Seats of Alpha: 9")).toBeVisible();
  await admin.getByRole("button", { name: "Dismiss" }).click();
  // On a link, Enter would follow it, so F2 edits.
  await admin.getByRole("link", { name: "zeta.test/login" }).focus();
  await admin.keyboard.press("F2");
  await expect(admin.getByRole("textbox", { name: "Site of Zeta" })).toHaveValue("https://zeta.test/login");
  await admin.keyboard.press("Escape");
});

test("rows sort, filter and move", async () => {
  const sort = async (column: string, name: string) => {
    await admin.getByRole("button", { name: `${column}, column options` }).click();
    await admin.getByRole("menuitem", { name }).click();
  };
  await expect(firstColumn(admin)).toHaveText(["Zeta", "Alpha"]);
  await sort("Seats", "Sort ascending");
  await expect(firstColumn(admin)).toHaveText(["Alpha", "Zeta"]);
  await expect(admin.getByRole("columnheader", { name: "Seats" })).toHaveAttribute("aria-sort", "ascending");
  await sort("Seats", "Clear sort");
  await expect(firstColumn(admin)).toHaveText(["Zeta", "Alpha"]);

  const filter = admin.getByLabel("Filter rows");
  await filter.fill("team olive");
  await expect(firstColumn(admin)).toHaveText(["Zeta"]);
  await expect(admin.getByText("1 of 2 rows")).toBeVisible();
  await filter.fill("");

  await cell(admin, "Options for Alpha").click();
  await admin.getByRole("menuitem", { name: "Move up" }).click();
  await expect(firstColumn(admin)).toHaveText(["Alpha", "Zeta"]);
  await cell(admin, "Options for Alpha").click();
  await admin.getByRole("menuitem", { name: "Add row below" }).click();
  await admin.getByRole("textbox", { name: "Name of untitled row" }).fill("Middle");
  await admin.keyboard.press("Enter");
  await expect(firstColumn(admin)).toHaveText(["Alpha", "Middle", "Zeta"]);
  await cell(admin, "Options for Middle").click();
  await admin.getByRole("menuitem", { name: "Delete row" }).click();
  await admin.getByRole("button", { name: "Delete row" }).click();
  await expect(firstColumn(admin)).toHaveText(["Alpha", "Zeta"]);
  await expect(cell(admin, "Options for Zeta")).toBeFocused();
});

test("working alongside a colleague loses nothing", async () => {
  const colleague = await admin.context().newPage();
  await colleague.goto(address);
  /** Coming back to the tab loads other people's changes, at most every five seconds. */
  const arrives = (text: string) =>
    expect(async () => {
      await admin.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(admin.locator("tbody").getByText(text, { exact: true })).toHaveCount(1, { timeout: 500 });
    }).toPass({ timeout: 15_000 });

  // The dialog is open while a choice is added elsewhere.
  await admin.getByRole("button", { name: "Plan, column options" }).click();
  await admin.getByRole("menuitem", { name: "Edit column" }).click();
  await colleague.getByRole("button", { name: "Plan, column options" }).click();
  await colleague.getByRole("menuitem", { name: "Edit column" }).click();
  await colleague.getByRole("dialog").getByRole("button", { name: "Add choice" }).click();
  await colleague.getByRole("textbox", { name: "Choice 3" }).fill("Huge");
  await colleague.getByRole("button", { name: "Save column" }).click();
  await expect(colleague.getByRole("dialog")).toHaveCount(0);
  await cell(colleague, "Plan of Alpha: empty").click();
  await colleague.getByRole("menuitemradio", { name: "Huge" }).click();
  await expect(cell(colleague, "Plan of Alpha: Huge")).toBeVisible();
  await arrives("Huge");
  await admin.getByRole("button", { name: "Save column" }).click();
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  await admin.reload();
  await expect(cell(admin, "Plan of Alpha: Huge")).toBeVisible();

  // A cell is open, untouched, while its value changes elsewhere.
  await cell(admin, "Seats of Zeta: 12").click();
  await cell(colleague, "Seats of Zeta: 12").click();
  await colleague.getByRole("textbox", { name: "Seats of Zeta" }).fill("15");
  await colleague.keyboard.press("Enter");
  // Saved after the other, so once this is here, so is that.
  await cell(colleague, "Seats of Alpha: 9").click();
  await colleague.getByRole("textbox", { name: "Seats of Alpha" }).fill("11");
  await colleague.keyboard.press("Enter");
  await arrives("11");
  await admin.keyboard.press("Enter");
  await admin.reload();
  await expect(cell(admin, "Seats of Zeta: 15")).toBeVisible();
  await colleague.close();

  // Straight from typing to Add row, which saves the cell and adds the row.
  await cell(admin, "Seats of Alpha: 11").click();
  await admin.getByRole("textbox", { name: "Seats of Alpha" }).fill("10");
  await admin.getByRole("button", { name: "Add row", exact: true }).click();
  await admin.getByRole("textbox", { name: "Name of untitled row" }).fill("Gone");
  await admin.keyboard.press("Enter");
  await expect(cell(admin, "Seats of Alpha: 10")).toBeVisible();

  // An edit that takes its row out of the filter leaves the keyboard in the table.
  await admin.getByLabel("Filter rows").fill("gone");
  await cell(admin, "Name of Gone: Gone").click();
  await admin.getByRole("textbox", { name: "Name of Gone" }).fill("Other");
  await admin.keyboard.press("Enter");
  await expect(admin.getByText("No rows match.")).toBeVisible();
  await expect(admin.getByRole("region", { name: "Accounts, table" })).toBeFocused();
  await admin.getByLabel("Filter rows").fill("");
  await cell(admin, "Options for Other").click();
  await admin.getByRole("menuitem", { name: "Delete row" }).click();
  await admin.getByRole("button", { name: "Delete row" }).click();
  await expect(firstColumn(admin)).toHaveText(["Alpha", "Zeta"]);
});

test("columns change, and a removed choice empties its cells", async () => {
  await admin.getByRole("button", { name: "Plan, column options" }).click();
  await admin.getByRole("menuitem", { name: "Edit column" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Tier");
  await dialog.getByRole("button", { name: "Remove Team" }).click();
  await expect(dialog.getByText("Cells that hold a removed choice will become empty.")).toBeVisible();
  await shot(admin, "table-column");
  await dialog.getByRole("button", { name: "Save column" }).click();
  await expect(cell(admin, "Tier of Zeta: empty")).toBeVisible();
  await admin.getByRole("button", { name: "Renews, column options" }).click();
  await admin.getByRole("menuitem", { name: "Delete column" }).click();
  await admin.getByRole("button", { name: "Cancel" }).click();
  await expect(admin.getByRole("button", { name: "Renews, column options" })).toBeFocused();
  await admin.keyboard.press("Enter");
  await admin.getByRole("menuitem", { name: "Delete column" }).click();
  await admin.getByRole("button", { name: "Delete column" }).click();
  await expect(admin.getByRole("button", { name: "Renews, column options" })).toHaveCount(0);
  await expect(admin.getByRole("button", { name: "Owner, column options" })).toBeFocused();
});

test("a guest reads a shared table and cannot change it", async ({ browser }) => {
  const who = `tables-guest-${run}@client.test`;
  await admin.goto(`${board}/settings#access`);
  await admin.getByLabel("Email", { exact: true }).fill(who);
  await admin.getByRole("button", { name: "Send invitation" }).click();
  const link = /(http\S+\/invite\/\S+)/.exec(await email(who, /invited to a board/))![1]!;
  const client = await open(browser);
  await signIn(client, who, "Chris Client");
  await client.goto(link);
  await client.getByRole("button", { name: "Join Website" }).click();
  await expect(client).toHaveURL(new RegExp(`${board}$`));
  expect((await client.goto(address))?.status()).toBe(404);

  await admin.goto(address);
  await admin.locator("article").getByRole("button", { name: "Options for Accounts" }).click();
  await admin.getByRole("menuitem", { name: "Share with guests" }).click();
  await admin.getByRole("button", { name: "Share page" }).click();
  await expect(admin.locator("article").getByText("Shared with guests")).toBeVisible();

  await client.goto(address);
  await expect(firstColumn(client)).toHaveText(["Alpha", "Zeta"]);
  await expect(client.getByRole("button", { name: /Add row|Add column|Options for|Rename|of Zeta/ })).toHaveCount(0);
  await client.getByRole("button", { name: "Name, column options" }).click();
  await expect(client.getByRole("menuitem")).toHaveText(["Sort ascending", "Sort descending"]);
});

test("a table fits a phone and dark mode", async () => {
  await admin.setViewportSize({ width: 375, height: 812 });
  await admin.goto(address);
  await expect(firstColumn(admin)).toHaveCount(2);
  // The table scrolls inside its own frame, not the page.
  expect(await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(admin, "table-mobile");
  // The names stay beside the cells they belong to.
  const name = firstColumn(admin).first();
  const before = (await name.boundingBox())!.x;
  const scrolled = await admin.getByRole("region", { name: "Accounts, table" }).evaluate((region) => {
    region.scrollLeft = region.scrollWidth;
    return region.scrollLeft;
  });
  expect(scrolled).toBeGreaterThan(50);
  expect(Math.abs((await name.boundingBox())!.x - before)).toBeLessThan(2);
  await admin.setViewportSize({ width: 1280, height: 720 });
  await admin.evaluate(() => localStorage.setItem("theme", "dark"));
  await admin.goto(address);
  await expect(firstColumn(admin)).toHaveCount(2);
  await shot(admin, "table-dark");
});
