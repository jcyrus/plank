import { type BrowserContext, expect, type Locator, type Page, test } from "@playwright/test";
import { email, OPERATOR, run, shot, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const slug = `deck-${run}`;
const board = `/w/${slug}/b/WEB`;
const contexts: BrowserContext[] = [];
let admin: Page;
let member: Page;
let viewer: Page;

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const cards = (page: Page, name: string) => column(page, name).locator("[data-task]");
const card = (page: Page, title: string) => page.locator("[data-task]", { hasText: title });

async function drag(page: Page, from: Locator, to: Locator, part = 0.5): Promise<void> {
  const [a, b] = [(await from.boundingBox())!, (await to.boundingBox())!];
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 6, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height * part, { steps: 12 });
  await page.waitForTimeout(100);
  await page.mouse.up();
}
/** Space, then the short gap any person leaves: the drag library starts listening for arrows a moment later. */
async function pickUp(page: Page, title: string): Promise<void> {
  await card(page, title).focus();
  await page.keyboard.press("Space");
  await expect(page.getByText(new RegExp(`^${title} is over`))).toBeAttached();
  await page.waitForTimeout(150);
}
const saved = (page: Page) => expect(page.locator("[data-saving]")).toHaveCount(0);
/** Waits for the change to reach the server, then proves it by reloading. */
async function reload(page: Page): Promise<void> {
  await saved(page);
  await page.reload();
}

test.beforeAll(async ({ browser }) => {
  const open = async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    contexts.push(context);
    return context.newPage();
  };
  [admin, member, viewer] = [await open(), await open(), await open()];
  await signIn(admin, OPERATOR, "Olive Operator");
  await admin.goto("/workspaces/new");
  await admin.getByLabel("Client or team name").fill("Deck");
  await admin.getByLabel("Address").fill(slug);
  await admin.getByRole("button", { name: "Create workspace" }).click();
  await expect(admin.getByRole("heading", { name: "No boards yet" })).toBeVisible();

  for (const [page, role, name] of [[member, "member", "Mia Member"], [viewer, "viewer", "Vic Viewer"]] as const) {
    const address = `${role}-${run}@deck.test`;
    await admin.goto(`/w/${slug}/members`);
    await admin.getByLabel("Email").fill(address);
    await admin.getByLabel("Role", { exact: true }).selectOption(role);
    await admin.getByRole("button", { name: "Send invitation" }).click();
    await signIn(page, address, name);
    await page.goto(/(http\S+\/invite\/\S+)/.exec(await email(address, /been invited/))![1]!);
    await page.getByRole("button", { name: "Join Deck" }).click();
    await expect(page.getByRole("heading", { name: "No boards yet" })).toBeVisible();
  }
});
test.afterAll(() => Promise.all(contexts.map((context) => context.close())));

test("an admin sets up a board, its columns and labels", async () => {
  await admin.goto(`/w/${slug}`);
  await admin.getByRole("link", { name: "Create board" }).click();
  await admin.getByLabel("Board name").fill("Website");
  await expect(admin.getByLabel("Key")).toHaveValue("WEB");
  await admin.getByRole("button", { name: "Create board" }).click();
  await expect(admin).toHaveURL(new RegExp(`${board}$`));

  await admin.getByRole("button", { name: "Add column" }).click();
  await admin.getByLabel("Column name").fill("Review");
  await admin.getByRole("button", { name: "Add column" }).click();
  await expect(column(admin, "Review")).toBeVisible();
  await admin.getByRole("button", { name: "Close" }).click();
  await drag(admin, admin.getByRole("button", { name: "Reorder Review" }), column(admin, "Done"));
  const headings = () => admin.locator("section h2").allTextContents();
  await expect.poll(headings).toEqual(["To do", "In progress", "Review", "Done"]);
  await reload(admin);
  expect(await headings()).toEqual(["To do", "In progress", "Review", "Done"]);

  await admin.getByRole("button", { name: "Review column options" }).click();
  await admin.getByRole("menuitem", { name: "Rename" }).click();
  await admin.getByLabel("Column name").fill("Client review");
  await admin.getByRole("button", { name: "Save" }).click();
  await expect(column(admin, "Client review")).toBeVisible();

  await admin.goto(`/w/${slug}/settings`);
  for (const [name, colour] of [["Bug", "Red"], ["Copy", "Green"]] as const) {
    await admin.getByLabel("New label name").fill(name);
    await admin.getByLabel("New label colour").selectOption({ label: colour });
    await admin.getByRole("button", { name: "Add label" }).click();
    await expect(admin.getByLabel(`Name of ${name}`)).toBeVisible();
  }
  await admin.getByLabel("New label name").fill("bug");
  await admin.getByRole("button", { name: "Add label" }).click();
  await expect(admin.getByText("There is already a label with that name.")).toBeVisible();
  await shot(admin, "labels");
});

test("a member adds and moves tasks by mouse and keyboard", async () => {
  await member.goto(board);
  await member.locator("body").press("c");
  for (const title of ["Fix header", "Write copy", "Pick fonts"]) {
    await member.getByLabel("Task title").fill(title);
    await member.getByLabel("Task title").press("Enter");
    await expect(card(member, title)).toBeVisible();
    await expect(member.getByLabel("Task title")).toHaveValue("");
  }
  await member.getByLabel("Task title").press("Escape");

  // Within a column, into an empty one, and between two tasks.
  await drag(member, card(member, "Pick fonts"), card(member, "Fix header"), 0.2);
  await expect(cards(member, "To do")).toContainText(["Pick fonts", "Fix header", "Write copy"]);
  await drag(member, card(member, "Fix header"), column(member, "In progress"));
  await expect(cards(member, "In progress")).toContainText(["Fix header"]);
  await reload(member);
  await expect(cards(member, "To do")).toContainText(["Pick fonts", "Write copy"]);
  await expect(cards(member, "In progress")).toContainText(["Fix header"]);

  // Space picks up, arrows move, Space drops.
  await pickUp(member, "Pick fonts");
  await member.keyboard.press("ArrowDown");
  await expect(member.getByText("Pick fonts is over To do, position 2 of 2.")).toBeAttached();
  await member.keyboard.press("Space");
  await expect(cards(member, "To do")).toContainText(["Write copy", "Pick fonts"]);
  await saved(member);

  // Sideways into an empty column, then back beside a task.
  for (const [arrow, name, place] of [
    ["ArrowRight", "Client review", "Client review, position 1 of 1"],
    ["ArrowLeft", "In progress", "In progress, position 1 of 2"],
  ] as const) {
    await pickUp(member, "Pick fonts");
    await member.keyboard.press(arrow);
    if (name === "Client review") {
      await expect(member.getByText("Pick fonts is over In progress, position 1 of 2.")).toBeAttached();
      await member.keyboard.press(arrow);
    }
    await expect(member.getByText(`Pick fonts is over ${place}.`)).toBeAttached();
    await member.keyboard.press("Space");
    await expect(cards(member, name)).toContainText(["Pick fonts"]);
    await expect(card(member, "Pick fonts")).toBeFocused();
    await saved(member);
  }
  await card(member, "Pick fonts").focus();
  await member.keyboard.press("[");
  await expect(cards(member, "To do")).toContainText(["Write copy", "Pick fonts"]);

  // Brackets change column and keep focus on the task.
  await card(member, "Pick fonts").focus();
  await member.keyboard.press("]");
  await expect(cards(member, "In progress")).toContainText(["Fix header", "Pick fonts"]);
  await expect(card(member, "Pick fonts")).toBeFocused();
  await member.keyboard.press("ArrowUp");
  await expect(card(member, "Fix header")).toBeFocused();
  await member.keyboard.press("ArrowLeft");
  await expect(card(member, "Write copy")).toBeFocused();
  await reload(member);
  await expect(cards(member, "In progress")).toContainText(["Fix header", "Pick fonts"]);
});

test("a refused move goes back and says why", async () => {
  await member.goto(board);
  await member.route(`**${board}*`, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await drag(member, card(member, "Write copy"), column(member, "Client review"));
  await expect(member.getByText("Plank could not be reached, so nothing was saved.")).toBeVisible();
  await expect(cards(member, "To do")).toContainText(["Write copy"]);
  await expect(cards(member, "Client review")).toHaveCount(0);

  // Typed text survives a refused save, and closing asks before discarding it.
  await card(member, "Write copy").click();
  const title = member.getByRole("dialog").getByLabel("Title");
  await title.fill("Write better copy");
  await title.press("Enter");
  await expect(member.getByRole("dialog").getByText("Plank could not be reached")).toBeVisible();
  await expect(title).toHaveValue("Write better copy");
  member.once("dialog", (dialog) => void dialog.accept());
  await member.keyboard.press("Escape");
  await expect(member.getByRole("dialog")).toHaveCount(0);
  await expect(card(member, "Write copy")).toBeVisible();
  await member.unroute(`**${board}*`);
});

test("task details save, and hostile Markdown is harmless", async () => {
  await member.goto(board);
  await card(member, "Fix header").focus();
  await member.keyboard.press("Enter");
  await expect(member).toHaveURL(/task=WEB-1/);
  const panel = member.getByRole("dialog");
  await panel.getByLabel("Title").fill("Fix the header");
  await panel.getByLabel("Title").press("Enter");
  await panel.getByLabel("Assignee").selectOption({ label: "Mia Member" });
  await panel.getByLabel("Priority").selectOption({ label: "Urgent" });
  await panel.getByLabel("Due date", { exact: true }).fill("2020-02-03");
  await panel.getByRole("button", { name: "Add labels" }).click();
  await member.getByRole("menuitemcheckbox", { name: "Bug" }).click();
  await member.keyboard.press("Escape");

  const external: string[] = [];
  member.on("request", (request) => {
    if (!request.url().startsWith("http://localhost")) external.push(request.url());
  });
  member.on("dialog", (dialog) => {
    throw new Error(`Unexpected dialog: ${dialog.message()}`);
  });
  await panel.getByRole("button", { name: "Edit description" }).click();
  await panel.getByLabel("Description", { exact: true }).last().fill(
    [
      "**Bold** and [safe](https://example.com)",
      "[click](javascript:alert(1)) [data](data:text/html,x)",
      "<script>alert(1)</script><img src=x onerror=alert(1)>",
      "![pixel](https://tracker.example/p.png)",
      "- [x] done",
    ].join("\n\n"),
  );
  await panel.getByRole("button", { name: "Save description" }).click();
  await expect(panel.locator("strong", { hasText: "Bold" })).toBeVisible();
  await expect(panel.getByRole("link", { name: "safe" })).toHaveAttribute("rel", /noopener/);
  const html = await panel.innerHTML();
  expect(html).not.toMatch(/javascript:|data:text|onerror|<script|<img/i);
  await expect(panel.getByRole("link", { name: "pixel" })).toHaveAttribute("href", "https://tracker.example/p.png");
  await expect(panel.getByRole("link", { name: "click" })).toHaveCount(0);
  expect(external).toEqual([]);

  await panel.getByLabel("Add a comment").fill("Looks _good_");
  await panel.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(panel.locator("em", { hasText: "good" })).toBeVisible();
  await expect(panel.getByLabel("Add a comment")).toHaveValue("");
  await shot(member, "task-panel");

  await reload(member);
  await expect(panel.getByLabel("Title")).toHaveValue("Fix the header");
  await expect(panel.getByLabel("Due date", { exact: true })).toHaveValue("2020-02-03");
  await expect(panel.getByLabel("Assignee").locator("option:checked")).toHaveText("Mia Member");
  await member.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(card(member, "Fix the header")).toBeFocused();
  await expect(card(member, "Fix the header")).toContainText("Overdue since");
  await shot(member, "board");
  member.removeAllListeners("dialog");
});

test("a conflicting description edit keeps both versions", async () => {
  for (const page of [admin, member]) {
    await page.goto(`${board}?task=WEB-2`);
    await page.getByRole("button", { name: "Edit description" }).click();
  }
  const editor = (page: Page) => page.getByRole("dialog").locator("textarea[aria-label=Description]");
  await editor(admin).fill("From the admin");
  await admin.getByRole("button", { name: "Save description" }).click();
  await expect(admin.getByRole("dialog").getByText("From the admin")).toBeVisible();

  await editor(member).fill("From the member");
  await member.getByRole("button", { name: "Save description" }).click();
  await expect(member.getByText("Someone else changed this description")).toBeVisible();
  await expect(member.getByRole("dialog").getByText("From the admin")).toBeVisible();
  await expect(editor(member)).toHaveValue("From the member");
  await shot(member, "conflict");

  // Closing asks before discarding.
  member.once("dialog", (dialog) => void dialog.dismiss());
  await member.keyboard.press("Escape");
  await expect(editor(member)).toHaveValue("From the member");
  await member.getByRole("button", { name: "Replace theirs with mine" }).click();
  await expect(member.getByRole("dialog").locator("p", { hasText: "From the member" })).toBeVisible();
});

test("a link to a missing task says so and leaves the board working", async () => {
  await member.goto(`${board}?task=WEB-999`);
  await expect(member.getByText("That task does not exist, or it has been deleted.")).toBeVisible();
  await member.locator("body").press("c");
  await expect(member.getByLabel("Task title")).toBeVisible();
  await member.getByRole("button", { name: "Dismiss" }).click();
  await expect(member).toHaveURL(new RegExp(`${board}$`));
});

test("dragging works while a filter hides other tasks", async () => {
  await member.goto(`${board}?assignee=none`);
  await expect(card(member, "Fix the header")).toHaveCount(0);
  await drag(member, card(member, "Write copy"), card(member, "Pick fonts"), 0.2);
  await expect(cards(member, "In progress")).toContainText(["Write copy", "Pick fonts"]);
  await saved(member);
  await member.goto(board);
  await expect(cards(member, "In progress")).toContainText(["Fix the header", "Write copy", "Pick fonts"]);
  await card(member, "Write copy").focus();
  await member.keyboard.press("[");
  await expect(cards(member, "To do")).toContainText(["Write copy"]);
  await saved(member);
});

test("filters and the list view share one address", async () => {
  await member.goto(board);
  await member.getByRole("button", { name: "Filter" }).click();
  await member.getByRole("menuitemcheckbox", { name: "Overdue" }).click();
  await member.keyboard.press("Escape");
  await expect(member.locator("[data-task]")).toHaveCount(1);
  await member.getByRole("button", { name: "list", exact: true }).click();
  await expect(member).toHaveURL(/due=overdue.*view=list|view=list.*due=overdue/);
  await reload(member);
  await expect(member.locator("[data-task]")).toHaveCount(1);
  await member.getByRole("button", { name: "Clear filters" }).click();
  await expect(member.locator("[data-task]")).toHaveCount(3);
  await shot(member, "list");
  await card(member, "Write copy").click();
  await expect(member.getByRole("dialog")).toBeVisible();
  await member.keyboard.press("Escape");
  await expect(member).toHaveURL(/view=list$/);
});

test("a viewer reads everything and has no controls", async () => {
  await viewer.goto(board);
  await expect(card(viewer, "Fix the header")).toBeVisible();
  await expect(viewer.getByRole("button", { name: /Add task|New task|Add column|Reorder|column options/ })).toHaveCount(0);
  await viewer.locator("body").press("c");
  await expect(viewer.getByLabel("Task title")).toHaveCount(0);
  await drag(viewer, card(viewer, "Write copy"), column(viewer, "Client review"));
  await expect(cards(viewer, "To do")).toContainText(["Write copy"]);
  await card(viewer, "Fix the header").click();
  const panel = viewer.getByRole("dialog");
  await expect(panel.getByText("Looks good")).toBeVisible();
  await expect(panel.locator(":is(input, textarea, select):enabled")).toHaveCount(0);
  await expect(panel.getByRole("button")).toHaveCount(1);
  await viewer.setViewportSize({ width: 390, height: 844 });
  await viewer.emulateMedia({ colorScheme: "dark" });
  await shot(viewer, "task-viewer-mobile-dark");
  await viewer.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  expect(await viewer.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(viewer, "board-viewer-mobile-dark");
  expect((await viewer.goto(`${board}/settings`))?.status()).toBe(404);
});

test("archiving, restoring, deleting a column and deleting the board", async () => {
  await member.goto(`${board}?task=WEB-3`);
  await expect(member.getByRole("button", { name: "Delete task" })).toHaveCount(0);
  await member.getByRole("button", { name: "Archive task" }).click();
  await expect(member.getByRole("dialog")).toHaveCount(0);
  await expect(card(member, "Pick fonts")).toHaveCount(0);
  await member.getByRole("link", { name: "Archived tasks" }).click();
  await member.getByRole("link", { name: /Pick fonts/ }).click();
  await member.getByRole("button", { name: "Restore" }).click();
  await expect(member.getByText("This task is archived.")).toHaveCount(0);

  await admin.goto(board);
  await admin.getByRole("button", { name: "In progress column options" }).click();
  await admin.getByRole("menuitem", { name: "Delete column" }).click();
  await admin.getByLabel("Move its tasks to").selectOption({ label: "Client review" });
  await admin.getByRole("button", { name: "Delete column" }).click();
  await expect(column(admin, "In progress")).toHaveCount(0);
  await expect(cards(admin, "Client review")).toContainText(["Fix the header", "Pick fonts"]);

  await admin.goto(`${board}/settings`);
  await shot(admin, "board-settings");
  await admin.getByLabel("Type WEB to confirm").fill("WEB");
  await admin.getByRole("button", { name: "Delete board" }).click();
  await expect(admin.getByRole("heading", { name: "No boards yet" })).toBeVisible();
  expect((await member.goto(board))?.status()).toBe(404);
});
