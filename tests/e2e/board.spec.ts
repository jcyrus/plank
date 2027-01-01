import { readFile } from "node:fs/promises";
import { type BrowserContext, expect, type Locator, type Page, type Request, test } from "@playwright/test";
import { email, listening, OPERATOR, run, shortcut, shot, signIn } from "./helpers";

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
  // For 50 ms after a drop, the drag library ignores clicks.
  await page.waitForTimeout(60);
}
/** Space, then the short gap any person leaves: the drag library starts listening for arrows a moment later. */
async function pickUp(page: Page, title: string): Promise<void> {
  await card(page, title).focus();
  await page.keyboard.press("Space");
  await expect(page.getByText(new RegExp(`^${title} is over`))).toBeAttached();
  await page.waitForTimeout(150);
}
/** The description being edited, as rich text or as Markdown. */
const editor = (page: Page) => page.getByRole("dialog").getByRole("textbox", { name: "Description", exact: true });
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
  await admin.getByRole("tab", { name: "Labels" }).click();
  for (const [name, colour] of [["Bug", "Red"], ["Copy", "Green"]] as const) {
    await admin.getByLabel("New label name").fill(name);
    await admin.getByLabel("New label colour").selectOption({ label: colour });
    await admin.getByRole("button", { name: "Add label" }).click();
    await expect(admin.getByLabel(`Actions for ${name}`)).toBeVisible();
  }
  await admin.getByLabel("New label name").fill("bug");
  await admin.getByRole("button", { name: "Add label" }).click();
  await expect(admin.getByText("There is already a label with that name.")).toBeVisible();
  await shot(admin, "labels");
});

test("narrow pages center within the workspace and fit mobile screens", async () => {
  const original = admin.viewportSize()!;
  try {
    for (const path of ["settings", "members", "inbox", "import", "boards/new", "b/WEB/settings", "b/WEB/archive"]) {
      await admin.setViewportSize({ width: 1800, height: 900 });
      await admin.goto(`/w/${slug}/${path}`);
      const main = admin.getByRole("main");
      await expect(main.locator("h1")).toBeVisible();
      const offset = await main.evaluate((el) => {
        const area = el.getBoundingClientRect();
        const content = el.querySelector("h1")!.closest("main > div")!.getBoundingClientRect();
        return Math.abs((content.left - area.left) - (area.right - content.right));
      });
      expect(offset, path).toBeLessThan(2);
      await admin.setViewportSize({ width: 390, height: 844 });
      await expect.poll(() => admin.evaluate(() => document.documentElement.scrollWidth), { message: path }).toBeLessThanOrEqual(390);
    }
  } finally {
    await admin.setViewportSize(original);
  }
});

test("the keyboard can skip the sidebar", async () => {
  await admin.goto(board);
  await expect(admin.getByRole("heading", { name: "Website", level: 1 })).toBeVisible();
  const skip = admin.getByRole("link", { name: "Skip to content" });
  await expect(skip).not.toBeInViewport();
  await admin.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await admin.keyboard.press("Enter");
  await expect(admin.getByRole("main")).toBeFocused();
});

test("a workspace viewer administers a restricted board without workspace privileges", async () => {
  await admin.goto(`/w/${slug}/settings#members`);
  const options = admin.getByRole("button", { name: "Board options for Website" });
  await admin.getByRole("navigation", { name: "Boards" }).getByRole("link", { name: "Website" }).hover();
  await expect(options).toHaveCSS("opacity", "1");
  await options.click();
  await admin.getByRole("menuitem", { name: "Board settings" }).click();
  await expect(admin.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
  await options.press("Enter");
  await admin.getByRole("menuitem", { name: "Manage members" }).click();
  await expect(admin.getByRole("tab", { name: "Access" })).toHaveAttribute("aria-selected", "true");
  admin.once("dialog", (dialog) => dialog.accept());
  await admin.getByRole("button", { name: "Restrict board" }).click();
  await expect(admin.getByRole("button", { name: "Open to workspace" })).toBeVisible();
  expect((await viewer.goto(board))?.status()).toBe(404);
  await admin.goto(`/w/${slug}/settings#members`);
  await admin.getByRole("button", { name: "Board access for Vic Viewer: No boards" }).click();
  const role = admin.getByLabel("Role on Website for Vic Viewer");
  await role.selectOption("viewer");
  await expect(admin.getByRole("button", { name: "Board access for Vic Viewer: Website" })).toBeVisible();
  await admin.setViewportSize({ width: 390, height: 844 });
  await expect(options).toBeHidden();
  await admin.screenshot({ path: "test-results/people-mobile.png", fullPage: true });
  await admin.getByRole("button", { name: /^Menu/ }).click();
  await expect(options).toHaveCSS("opacity", "1");
  await expect.poll(() => admin.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const boardsNav = await admin.getByRole("navigation", { name: "Boards" }).boundingBox();
  const workspaceNav = await admin.getByRole("navigation", { name: "Workspace", exact: true }).boundingBox();
  expect(boardsNav!.y + boardsNav!.height).toBeLessThanOrEqual(workspaceNav!.y);
  await admin.getByRole("navigation", { name: "Workspace", exact: true }).getByRole("link", { name: "Members" }).click();
  await expect(admin).toHaveURL(`/w/${slug}/members`);
  await expect(admin.getByRole("dialog", { name: "Menu" })).toHaveCount(0);
  await admin.goto(`/w/${slug}/settings#members`);
  await admin.getByRole("button", { name: "Board access for Vic Viewer: Website" }).click();
  await admin.setViewportSize({ width: 1280, height: 800 });
  await admin.screenshot({ path: "test-results/people.png", fullPage: true });
  admin.once("dialog", (dialog) => dialog.accept());
  await role.selectOption("");
  await expect(admin.getByRole("button", { name: "Board access for Vic Viewer: No boards" })).toBeVisible();
  await admin.goto(board + "/settings#access");
  await admin.getByLabel("New board role for Vic Viewer").selectOption("admin");
  await admin.getByRole("button", { name: "Add Vic Viewer" }).click();
  await expect(admin.getByLabel("Board role for Vic Viewer", { exact: true })).toHaveValue("admin");
  await viewer.goto(board + "/settings#columns");
  await expect(viewer.getByRole("button", { name: "Board options for Website" })).toBeAttached();
  await expect(viewer.getByRole("heading", { name: "Columns" })).toBeVisible();
  await expect(viewer.getByRole("button", { name: "Delete board" })).toHaveCount(0);
  await expect(viewer.getByRole("button", { name: "Open to workspace" })).toHaveCount(0);
  await viewer.getByLabel("New column").fill("Temporary");
  await viewer.getByRole("button", { name: "Add column" }).click();
  await viewer.getByRole("button", { name: "Delete Temporary" }).click();
  await viewer.getByRole("button", { name: "Delete column" }).click();
  await expect(viewer.getByLabel("Column name for Temporary")).toHaveCount(0);
  admin.once("dialog", (dialog) => dialog.accept());
  await admin.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(admin.getByRole("button", { name: "Add Vic Viewer" })).toBeVisible();
  expect((await viewer.goto(board + "/settings"))?.status()).toBe(404);
  admin.once("dialog", (dialog) => dialog.accept());
  await admin.getByRole("button", { name: "Open to workspace" }).click();
  await expect(admin.getByRole("button", { name: "Restrict board" })).toBeVisible();
});

test("a member adds and moves tasks by mouse and keyboard", async () => {
  await member.goto(board);
  await shortcut(member, "c", member.getByLabel("Task title"));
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

test("focus follows a task moved at the moment an earlier move is saved", async () => {
  await member.goto(board);
  await listening(member);
  await card(member, "Pick fonts").focus();
  await member.keyboard.press("[");
  await expect(cards(member, "To do").filter({ hasText: "Pick fonts" })).toBeFocused();
  await saved(member);
  // Too short a moment to hit with real keys: the save is on screen, but its effects have not run yet.
  await member.evaluate(() => {
    const seen = new MutationObserver(() => {
      if (document.querySelector("[data-saving]")) return;
      seen.disconnect();
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "[", bubbles: true, cancelable: true }));
    });
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "]", bubbles: true, cancelable: true }));
    // Once the first move shows as being saved.
    requestAnimationFrame(() => seen.observe(document.body, { attributes: true, attributeFilter: ["data-saving"], subtree: true }));
  });
  await expect(cards(member, "To do").filter({ hasText: "Pick fonts" })).toBeFocused();
  await saved(member);
  await member.keyboard.press("]");
  await expect(cards(member, "In progress").filter({ hasText: "Pick fonts" })).toBeFocused();
  await saved(member);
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
  await listening(member);
  await card(member, "Fix header").focus();
  await member.keyboard.press("Enter");
  await expect(member).toHaveURL(/task=WEB-1/);
  const panel = member.getByRole("dialog");
  await panel.getByLabel("Title").fill("Fix the header");
  await panel.getByLabel("Title").press("Enter");
  await panel.getByRole("button", { name: "Assign", exact: true }).click();
  await member.getByRole("menuitemcheckbox", { name: "Mia Member" }).click();
  await member.getByRole("menuitemcheckbox", { name: "Olive Operator" }).click();
  await member.getByRole("menuitemcheckbox", { name: "Vic Viewer" }).click();
  await member.getByRole("menuitemcheckbox", { name: "Vic Viewer" }).click();
  await member.keyboard.press("Escape");
  await expect(panel).toBeVisible();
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
  await panel.getByRole("button", { name: "Edit as Markdown" }).click();
  await editor(member).fill(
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
  const assignees = panel.getByRole("definition").filter({ has: member.getByRole("button", { name: "Edit assignees" }) });
  await expect(assignees).toContainText("Mia Member");
  await expect(assignees).toContainText("Olive Operator");
  await expect(assignees).not.toContainText("Vic Viewer");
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
  await editor(admin).fill("From the admin");
  await admin.getByRole("button", { name: "Save description" }).click();
  await expect(admin.getByRole("dialog").getByText("From the admin")).toBeVisible();

  await editor(member).fill("From the member");
  await member.getByRole("button", { name: "Save description" }).click();
  await expect(member.getByText("Someone else changed this description")).toBeVisible();
  await expect(member.getByRole("dialog").getByText("From the admin")).toBeVisible();
  await expect(editor(member)).toHaveText("From the member");
  await shot(member, "conflict");

  // Closing asks before discarding.
  member.once("dialog", (dialog) => void dialog.dismiss());
  await member.keyboard.press("Escape");
  await expect(editor(member)).toHaveText("From the member");
  await member.getByRole("button", { name: "Replace theirs with mine" }).click();
  await expect(member.getByRole("dialog").locator("p", { hasText: "From the member" })).toBeVisible();
});

test("a description is written as it will look", async () => {
  await member.goto(`${board}?task=WEB-3`);
  const panel = member.getByRole("dialog");
  const edit = panel.getByRole("button", { name: "Edit description" });
  const save = panel.getByRole("button", { name: "Save description" });
  await edit.click();
  await expect(editor(member)).toBeFocused();
  await member.keyboard.type("/head");
  await expect(panel.getByRole("option", { name: "Subheading" })).toBeVisible();
  await member.keyboard.press("Enter");
  await member.keyboard.type("Plan");
  await member.keyboard.press("Enter");
  await member.keyboard.type("**Soon**");
  await member.keyboard.type(" <b>1</b> * 2 * 3 @oli");
  await expect(panel.getByRole("option", { name: "Olive Operator" })).toBeVisible();
  // Escape closes the menu only.
  await member.keyboard.press("Escape");
  await expect(panel.getByRole("listbox", { name: "People to mention" })).toHaveCount(0);
  await expect(editor(member)).toBeVisible();
  for (let i = 0; i < 4; i += 1) await member.keyboard.press("Backspace");
  await member.keyboard.type("@oli");
  await panel.getByRole("option", { name: "Olive Operator" }).click();
  await member.keyboard.press("Enter");
  await member.keyboard.type("[ ] Buy");
  await member.keyboard.press("Enter");
  await panel.getByRole("button", { name: "Italic" }).click();
  await expect(panel.getByRole("button", { name: "Italic" })).toHaveAttribute("aria-pressed", "true");
  await member.keyboard.type("Ship");
  await member.keyboard.press("Enter");
  await member.keyboard.press("Enter");
  await panel.getByRole("button", { name: "Link", exact: true }).click();
  await panel.getByLabel("Link address").fill("javascript:alert(1)");
  await panel.getByLabel("Link address").press("Enter");
  await expect(panel.getByText("That address cannot be linked.")).toBeVisible();
  await panel.getByLabel("Link address").fill("example.com/a_b");
  await panel.getByLabel("Link address").press("Enter");
  await shot(member, "editor");
  await panel.getByRole("button", { name: "Edit as Markdown" }).click();
  await expect(editor(member)).toHaveValue(/^## Plan\n\n\*\*Soon\*\* .* \\\* 2 \\\* 3 /);
  await panel.getByRole("button", { name: "Edit as rich text" }).click();
  await editor(member).press("ControlOrMeta+Enter");

  await expect(save).toHaveCount(0);
  await expect(panel.getByRole("heading", { name: "Plan" })).toBeVisible();
  await expect(panel.locator("strong", { hasText: "Soon" })).toBeVisible();
  await expect(panel.getByText("<b>1</b> * 2 * 3 @Olive Operator")).toBeVisible();
  await expect(panel.locator("em", { hasText: "Ship" })).toBeVisible();
  await expect(panel.getByRole("checkbox")).toHaveCount(2);
  await expect(panel.getByRole("link", { name: "example.com/a_b" })).toHaveAttribute("href", "https://example.com/a_b");
  await admin.goto(`/w/${slug}/inbox`);
  // Opening the task marks only this one as read.
  await admin.getByRole("link", { name: /mentioned you in WEB-3/ }).click();
  await expect(admin.getByRole("dialog").getByRole("heading", { name: "Plan" })).toBeVisible();

  // Pasted Markdown becomes formatting.
  await edit.click();
  // Focus is the last thing the opening editor sets, after the cursor. Selecting before that would be undone.
  await expect(editor(member)).toBeFocused();
  await editor(member).press("ControlOrMeta+a");
  await editor(member).evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "## Pasted\n\n- one\n- **two**\n\n| a |\n| - |\n| b |");
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  await panel.getByRole("button", { name: "Edit as Markdown" }).click();
  await expect(editor(member)).toHaveValue("## Pasted\n\n- one\n- **two**\n\n| a |\n| - |\n| b |");
  await save.click();
  await expect(save).toHaveCount(0);

  // Opening the editor and clicking in it is not an edit, so closing does not ask.
  const stop = (dialog: { message(): string }) => {
    throw new Error(`Unexpected dialog: ${dialog.message()}`);
  };
  member.on("dialog", stop);
  await edit.click();
  await editor(member).click();
  await member.keyboard.press("ArrowUp");
  await member.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  member.off("dialog", stop);
});

test("a description the editor cannot hold is edited as Markdown, unchanged", async () => {
  await member.goto(`${board}?task=WEB-3`);
  const panel = member.getByRole("dialog");
  await panel.getByRole("button", { name: "Edit description" }).click();
  await panel.getByRole("button", { name: "Edit as Markdown" }).click();
  const source = "Logo: ![logo](https://example.com/p.png)";
  await editor(member).fill(source);
  await panel.getByRole("button", { name: "Edit as rich text" }).click();
  await expect(panel.getByText("only Markdown can hold")).toBeVisible();
  await expect(editor(member)).toHaveValue(source);
  await panel.getByRole("button", { name: "Save description" }).click();
  await expect(panel.getByRole("link", { name: "logo" })).toBeVisible();
  await panel.getByRole("button", { name: "Edit description" }).click();
  await expect(editor(member)).toHaveValue(source);

  // If the editor cannot be downloaded, Markdown still works.
  await member.reload();
  await member.waitForLoadState("networkidle");
  await member.route("**/*.js", (route) => route.abort());
  await panel.getByRole("button", { name: "Edit description" }).click();
  await expect(editor(member)).toHaveValue(source);
  await editor(member).fill("");
  await panel.getByRole("button", { name: "Save description" }).click();
  await expect(panel.getByText("No description.")).toBeVisible();
  await member.unrouteAll();
});

test("a link to a missing task says so and leaves the board working", async () => {
  await member.goto(`${board}?task=WEB-999`);
  await expect(member.getByText("That task does not exist, or it has been deleted.")).toBeVisible();
  await shortcut(member, "c", member.getByLabel("Task title"));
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
  await listening(member);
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

test("filters are saved, and come back in one click", async () => {
  await member.goto(board);
  const shown = member.locator("[data-task]");
  const group = member.getByRole("group", { name: "Saved filters" });
  const chip = (name: string) => group.getByRole("button", { name, exact: true });
  const save = member.getByRole("button", { name: "Save filter" });
  const total = await shown.count();
  await expect(group).toHaveCount(0);
  await expect(save).toHaveCount(0);

  await member.getByRole("button", { name: "Filter" }).click();
  await member.getByRole("menuitemcheckbox", { name: "Overdue" }).click();
  await member.keyboard.press("Escape");
  await save.click();
  await member.getByRole("textbox", { name: "Filter name" }).fill("Late work");
  await shot(member, "filter-save");
  await member.keyboard.press("Enter");
  await expect(chip("Late work")).toHaveAttribute("aria-pressed", "true");
  await expect(save).toHaveCount(0);
  await expect(member.getByRole("button", { name: "Filter (1)" })).toBeFocused();
  await reload(member);
  await expect(chip("Late work")).toHaveAttribute("aria-pressed", "true");
  await shot(member, "filter-saved");

  // Pressing it again clears it. It works the same in the list.
  await chip("Late work").click();
  await expect(shown).toHaveCount(total);
  await expect(chip("Late work")).toHaveAttribute("aria-pressed", "false");
  await member.getByRole("button", { name: "list", exact: true }).click();
  await chip("Late work").click();
  await expect(shown).toHaveCount(1);
  await expect(member).toHaveURL(/view=list/);

  // Saving under the same name says that it replaces, and undo brings the old one back.
  await member.getByRole("button", { name: "Filter (1)" }).click();
  await member.getByRole("menuitemcheckbox", { name: "No due date" }).click();
  await member.keyboard.press("Escape");
  await expect(chip("Late work")).toHaveAttribute("aria-pressed", "false");
  await save.click();
  await member.getByRole("textbox", { name: "Filter name" }).fill("late work");
  await member.getByRole("button", { name: "Replace" }).click();
  await expect(chip("late work")).toHaveAttribute("aria-pressed", "true");
  await expect(group.locator("[aria-pressed]")).toHaveCount(1);
  await member.keyboard.press("ControlOrMeta+z");
  await expect(chip("Late work")).toHaveAttribute("aria-pressed", "false");

  // Only its owner sees it, and a viewer can have their own.
  await viewer.goto(`${board}?priority=urgent`);
  await expect(viewer.getByRole("button", { name: "Save filter" })).toBeVisible();
  await expect(viewer.getByRole("group", { name: "Saved filters" })).toHaveCount(0);
  await viewer.getByRole("button", { name: "Save filter" }).click();
  await viewer.getByRole("textbox", { name: "Filter name" }).fill("Urgent");
  await viewer.keyboard.press("Enter");
  await viewer.getByRole("button", { name: "Delete the saved filter Urgent" }).click();
  await expect(viewer.getByRole("group", { name: "Saved filters" })).toHaveCount(0);
  await viewer.keyboard.press("ControlOrMeta+z");
  await expect(viewer.getByRole("button", { name: "Urgent", exact: true })).toBeVisible();
  await viewer.getByRole("button", { name: "Delete the saved filter Urgent" }).click();
  await reload(viewer);
  await expect(viewer.getByRole("button", { name: "Save filter" })).toBeVisible();
  await expect(viewer.getByRole("group", { name: "Saved filters" })).toHaveCount(0);

  await member.setViewportSize({ width: 390, height: 700 });
  await chip("Late work").click();
  await shot(member, "filter-phone");
  expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await member.setViewportSize({ width: 1280, height: 800 });
  await member.getByRole("button", { name: "Delete the saved filter Late work" }).click();
  await expect(group).toHaveCount(0);
  await saved(member);
});

test("the list sorts, keeps its header in view, and edits cells in place", async () => {
  await member.goto(`${board}?view=list`);
  const row = (title: string) => member.getByRole("row").filter({ has: card(member, title) });
  const titles = () => member.locator("[data-task]").evaluateAll((all) => all.map((one) => one.lastElementChild!.textContent));
  const header = (name: string) => member.getByRole("columnheader", { name: new RegExp(name) });
  const cell = (title: string, name: string) => row(title).getByRole("button", { name: new RegExp(`^${name} of`) });

  // Priority is chosen from a menu, by keyboard, and focus comes back to the cell.
  await cell("Write copy", "Priority").focus();
  await member.keyboard.press("Enter");
  await expect(member.getByRole("menuitemradio", { name: "Urgent" })).toBeVisible();
  await member.getByRole("menuitemradio", { name: "Urgent" }).focus();
  await member.keyboard.press("Enter");
  await expect(cell("Write copy", "Priority")).toHaveAccessibleName(/Urgent$/);
  await expect(cell("Write copy", "Priority")).toBeFocused();
  await expect(member.getByRole("dialog")).toHaveCount(0);

  // The due date can be typed. Escape leaves it alone, and so does a half-typed date.
  await member.keyboard.press("ArrowLeft");
  await expect(cell("Write copy", "Due date")).toBeFocused();
  await member.keyboard.press("Enter");
  await member.locator("table input[type=date]").fill("2031-05-06");
  await member.keyboard.press("Enter");
  await expect(row("Write copy")).toContainText("6 May 2031");
  await expect(cell("Write copy", "Due date")).toBeFocused();
  await member.keyboard.press("Enter");
  await member.locator("table input[type=date]").fill("");
  await member.keyboard.press("Escape");
  await expect(row("Write copy")).toContainText("6 May 2031");

  // Several people can be ticked before the menu closes.
  await cell("Write copy", "Assignees").click();
  await member.getByRole("menuitemcheckbox", { name: "Mia Member" }).click();
  await member.getByRole("menuitemcheckbox", { name: "Olive Operator" }).click();
  await member.keyboard.press("Escape");
  await expect(cell("Write copy", "Assignees")).toHaveAccessibleName(/Mia Member/);
  await expect(cell("Write copy", "Assignees")).toHaveAccessibleName(/Olive Operator/);

  // Someone quicker than the menu's fade keeps their place. Slowed down, so that the fade always loses.
  const cdp = await member.context().newCDPSession(member);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  for (let turn = 0; turn < 4; turn += 1) {
    await cell("Write copy", "Assignees").click();
    await expect(member.getByRole("menuitemcheckbox", { name: "Mia Member" })).toBeVisible();
    await member.keyboard.press("Escape");
    await card(member, "Pick fonts").focus();
    await member.keyboard.press("F2");
    await member.waitForTimeout(400);
    await expect(member.getByRole("textbox", { name: "Title of WEB-3" })).toBeFocused();
    await member.keyboard.press("Escape");
    await expect(card(member, "Pick fonts")).toBeFocused();
  }
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });

  // Renaming, by key.
  await card(member, "Pick fonts").focus();
  await member.keyboard.press("F2");
  await member.getByRole("textbox", { name: /^Title of/ }).fill("Pick two fonts");
  await member.keyboard.press("Enter");
  await expect(card(member, "Pick two fonts")).toBeFocused();
  await member.keyboard.press("F2");
  await member.getByRole("textbox", { name: /^Title of/ }).fill("Pick fonts");
  await member.keyboard.press("Enter");

  // A task moves to its new status, and focus moves with it.
  const status = await cell("Write copy", "Status").textContent();
  await cell("Write copy", "Status").click();
  await member.getByRole("menuitemradio", { name: "In progress" }).click();
  await expect(cell("Write copy", "Status")).toHaveText("In progress");
  await expect(cell("Write copy", "Status")).toBeFocused();
  await reload(member);
  await expect(cell("Write copy", "Status")).toHaveText("In progress");
  await expect(cell("Write copy", "Priority")).toHaveAccessibleName(/Urgent$/);
  await expect(cell("Write copy", "Assignees")).toHaveAccessibleName(/Mia Member/);
  await shot(member, "list");

  // Sorting is part of the address. Tasks without a value stay last both ways.
  await header("Due").getByRole("button").click();
  await expect(header("Due")).toHaveAttribute("aria-sort", "ascending");
  await expect.poll(titles).toEqual(["Fix the header", "Write copy", "Pick fonts"]);
  await header("Due").getByRole("button").click();
  await expect(member).toHaveURL(/sort=-due/);
  await expect.poll(titles).toEqual(["Write copy", "Fix the header", "Pick fonts"]);
  await reload(member);
  await expect(header("Due")).toHaveAttribute("aria-sort", "descending");
  await shot(member, "list-sorted");
  await header("Due").getByRole("button").click();
  await expect(member).not.toHaveURL(/sort=/);

  await member.setViewportSize({ width: 1280, height: 220 });
  await member.mouse.move(700, 150);
  await member.mouse.wheel(0, 90);
  await expect.poll(() => member.evaluate(() => window.scrollY)).toBeGreaterThan(40);
  expect((await header("Due").boundingBox())!.y).toBe(0);
  await member.setViewportSize({ width: 1280, height: 800 });

  // A click on an empty part of the row opens the task. Then everything goes back for the tests below.
  await row("Pick fonts").click({ position: { x: 320, y: 16 } });
  await expect(member.getByRole("dialog")).toBeVisible();
  await member.keyboard.press("Escape");
  await expect(member.getByRole("dialog")).toHaveCount(0);
  await cell("Write copy", "Status").click();
  await member.getByRole("menuitemradio", { name: status! }).click();
  await cell("Write copy", "Assignees").click();
  await member.getByRole("menuitemcheckbox", { name: "Mia Member" }).click();
  await member.getByRole("menuitemcheckbox", { name: "Olive Operator" }).click();
  await member.keyboard.press("Escape");
  await saved(member);
  await admin.goto(`${board}?task=WEB-2`);
  await expect(admin.getByRole("dialog").getByLabel("Priority")).toHaveValue("urgent");
});

test("changes can be undone, but not over someone else's", async () => {
  await member.goto(board);
  const undo = member.getByRole("button", { name: "Undo", exact: true });
  const order = async (name: string) => (await cards(member, name).allTextContents()).map((text) => /WEB-\d+/.exec(text)?.[0]);
  await expect(cards(member, "In progress")).toHaveCount(2);
  const before = await order("In progress");
  expect(before).toHaveLength(2);
  const first = member.locator("[data-task]", { hasText: before[0]! });

  // Moved by key, and back to the same place by the button.
  await first.focus();
  await member.keyboard.press("]");
  await expect(member.getByText(`${before[0]} moved to Client review`)).toBeVisible();
  await expect(cards(member, "Client review")).toHaveCount(1);
  await shot(member, "undo");
  await undo.click();
  await expect(member.getByText(`Undone: ${before[0]} moved to Client review`)).toBeVisible();
  await expect.poll(() => order("In progress")).toEqual(before);
  await expect(first).toBeFocused();
  await reload(member);
  expect(await order("In progress")).toEqual(before);

  // In the panel, several steps by shortcut. Text fields keep their own undo.
  await card(member, "Write copy").click();
  const panel = member.getByRole("dialog");
  const priority = panel.getByLabel("Priority");
  await expect(panel.getByRole("button", { name: "Edit description" })).toBeVisible();
  const was = await priority.inputValue();
  await priority.selectOption("low");
  await priority.selectOption("medium");
  await expect(panel.getByText("WEB-2 set to medium priority")).toBeVisible();
  await panel.getByLabel("Add a comment").fill("Draft");
  await member.keyboard.press("ControlOrMeta+z");
  await expect(panel.getByLabel("Add a comment")).toHaveValue("");
  await expect(priority).toHaveValue("medium");
  await priority.focus();
  await member.keyboard.press("ControlOrMeta+z");
  await expect(priority).toHaveValue("low");
  await member.keyboard.press("ControlOrMeta+z");
  await expect(priority).toHaveValue(was);

  // Archiving closes the panel. Undo puts the task back where it was.
  await saved(member);
  await panel.getByRole("button", { name: "Archive task" }).click();
  await expect(panel).toHaveCount(0);
  await expect(card(member, "Write copy")).toHaveCount(0);
  await undo.click();
  await expect(card(member, "Write copy")).toBeVisible();
  await reload(member);
  await expect(card(member, "Write copy")).toBeVisible();

  // Someone else has changed it since, so theirs stays.
  await member.goto(`${board}?view=list`);
  const cell = member.getByRole("button", { name: /^Priority of WEB-2/ });
  await cell.click();
  await member.getByRole("menuitemradio", { name: "Low" }).click();
  await expect(cell).toHaveAccessibleName(/Low$/);
  await saved(member);
  await admin.goto(`${board}?task=WEB-2`);
  await admin.getByRole("dialog").getByLabel("Priority").selectOption("high");
  await saved(admin);
  await admin.waitForTimeout(300);
  await member.keyboard.press("ControlOrMeta+z");
  await expect(member.getByText("Not undone: WEB-2 set to low priority.")).toBeVisible();
  await expect(cell).toHaveAccessibleName(/High$/);
  await member.getByRole("button", { name: "Dismiss" }).click();
  await expect(member.getByText("Not undone")).toHaveCount(0);
  await admin.getByRole("dialog").getByLabel("Priority").selectOption(was);
  await saved(admin);
});

test("several tasks are changed at once, and one undo takes it back", async () => {
  await member.goto(`${board}?view=list`);
  const row = (title: string) => member.getByRole("row").filter({ has: card(member, title) });
  const box = (title: string) => row(title).getByRole("checkbox");
  const cell = (title: string, name: string) => row(title).getByRole("button", { name: new RegExp(`^${name} of`) });
  const bar = member.getByRole("toolbar", { name: "Selected tasks" });
  const all = member.getByRole("checkbox", { name: "Select all tasks", exact: true });
  const undo = member.getByRole("button", { name: "Undo", exact: true });
  const table = () => member.locator("tbody").innerText();
  const tasks = member.locator("tbody [data-row]");
  const total = await tasks.count();
  expect(total).toBeGreaterThanOrEqual(3);
  await expect(bar).toHaveCount(0);
  await expect(row("Fix the header")).toContainText("2020");
  const before = await table();

  // Ticking a box does not open the task. Shift ticks everything in between.
  await tasks.first().getByRole("checkbox").click();
  await expect(bar).toContainText("1 selected");
  await expect(all).toBeChecked({ indeterminate: true });
  await tasks.last().getByRole("checkbox").click({ modifiers: ["Shift"] });
  await expect(bar).toContainText(`${total} selected`);
  await expect(all).toBeChecked();
  await expect(member.getByRole("dialog")).toHaveCount(0);
  await shot(member, "list-selected");

  // All move at once, and one undo puts each back where it was.
  await bar.getByRole("button", { name: "Status" }).click();
  await member.getByRole("menuitemradio", { name: "Client review" }).click();
  await expect(cell("Pick fonts", "Status")).toHaveText("Client review");
  await expect(cell("Write copy", "Status")).toHaveText("Client review");
  await expect(bar).toContainText(`${total} selected`);
  await saved(member);
  await shot(member, "list-selected-undo");
  const [notice, actions] = [(await undo.boundingBox())!, (await bar.boundingBox())!];
  expect(notice.y + notice.height).toBeLessThan(actions.y);
  await undo.click();
  await expect.poll(table).toBe(before);
  await saved(member);

  // A choice that only some of them have says so, and choosing it adds the rest.
  await bar.getByRole("button", { name: "Clear the selection" }).click();
  await expect(bar).toHaveCount(0);
  await cell("Write copy", "Assignees").click();
  await member.getByRole("menuitemcheckbox", { name: "Mia Member" }).click();
  await member.keyboard.press("Escape");
  await box("Write copy").click();
  await box("Pick fonts").click();
  await bar.getByRole("button", { name: "Assign" }).click();
  const mia = member.getByRole("menuitemcheckbox", { name: "Mia Member" });
  await expect(mia).toContainText("1 of 2");
  await mia.click();
  await expect(mia).toBeChecked();
  await shot(member, "list-assign");
  await member.keyboard.press("Escape");
  await expect(bar.getByRole("button", { name: "Assign" })).toBeFocused();
  await member.keyboard.press("ControlOrMeta+z");
  await expect(cell("Pick fonts", "Assignees")).toHaveAccessibleName(/none$/);
  await expect(cell("Write copy", "Assignees")).toHaveAccessibleName(/Mia Member/);
  await member.keyboard.press("ControlOrMeta+z");
  await expect(cell("Write copy", "Assignees")).toHaveAccessibleName(/none$/);
  await saved(member);

  // Due dates.
  await bar.getByRole("button", { name: "Due date" }).click();
  await member.getByLabel("Due date for the selected tasks").fill("2032-07-08");
  await member.keyboard.press("Enter");
  await expect(row("Pick fonts")).toContainText("8 Jul 2032");
  await expect(row("Write copy")).toContainText("8 Jul 2032");
  await expect(bar.getByRole("button", { name: "Due date" })).toBeFocused();
  await member.keyboard.press("ControlOrMeta+z");
  await expect.poll(table).toBe(before);

  // A task hidden by a filter is out of reach.
  await member.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await all.click();
  await expect(bar).toContainText(`${total} selected`);
  await member.getByRole("button", { name: "Filter" }).click();
  await member.getByRole("menuitem", { name: "Priority" }).click();
  await member.getByRole("menuitemcheckbox", { name: "Urgent" }).click();
  const urgent = await member.locator("tbody [data-row]", { hasText: "Urgent priority" }).count();
  expect(urgent).toBeLessThan(total);
  await expect(tasks).toHaveCount(urgent);
  await expect(bar).toContainText(`${urgent} selected`);
  await member.goto(`${board}?view=list`);
  await expect(tasks).toHaveCount(total);
  await listening(member);

  // By key alone: select two, archive them, and carry on from the task that takes their place.
  await tasks.nth(0).locator("[data-task]").focus();
  await member.keyboard.press("x");
  await member.keyboard.press("ArrowDown");
  await member.keyboard.press("Shift+X");
  await expect(bar).toContainText("2 selected");
  await member.keyboard.press("e");
  await expect(bar.getByRole("button", { name: "Status" })).toBeFocused();
  await bar.getByRole("button", { name: "Archive" }).focus();
  await member.keyboard.press("Enter");
  await expect(tasks).toHaveCount(total - 2);
  await expect(bar).toHaveCount(0);
  await expect(tasks.first().getByRole("checkbox")).toBeFocused();
  await member.keyboard.press("ControlOrMeta+z");
  await expect.poll(table).toBe(before);
  await reload(member);
  await expect.poll(table).toBe(before);

  // Someone else's later change survives the undo, and the notice says so.
  await box("Write copy").click();
  await box("Pick fonts").click();
  await bar.getByRole("button", { name: "Priority" }).click();
  await member.getByRole("menuitemradio", { name: "Low" }).click();
  await saved(member);
  await admin.goto(`${board}?view=list`);
  const theirs = admin.getByRole("row").filter({ has: card(admin, "Pick fonts") });
  await theirs.getByRole("button", { name: /^Priority of/ }).click();
  await admin.getByRole("menuitemradio", { name: "High" }).click();
  await saved(admin);
  await undo.click();
  await expect(member.getByText("Undone, except for 1 task changed or deleted since.")).toBeVisible();
  await expect(cell("Write copy", "Priority")).toHaveAccessibleName(/Urgent$/);
  await expect(cell("Pick fonts", "Priority")).toHaveAccessibleName(/High$/);
  await cell("Pick fonts", "Priority").click();
  await member.getByRole("menuitemradio", { name: "No priority" }).click();
  await expect.poll(table).toBe(before);
  await saved(member);

  // A failure puts everything back.
  await member.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await all.click();
  await bar.getByRole("button", { name: "Priority" }).click();
  await member.getByRole("menuitemradio", { name: "Low" }).click();
  await expect(member.getByText(/tasks were not changed/)).toBeVisible();
  await expect.poll(table).toBe(before);
  await member.unroute("**/*");
  await viewer.goto(`${board}?view=list`);
  await expect(card(viewer, "Pick fonts")).toBeVisible();
  await expect(viewer.getByRole("checkbox")).toHaveCount(0);
});

test("files are attached, downloaded and deleted", async () => {
  await member.goto(`${board}?task=WEB-1`);
  const files = member.getByRole("dialog").getByRole("region", { name: "Attachments" });
  const input = files.getByLabel("Files to attach");
  await input.setInputFiles([
    { name: "brief.html", mimeType: "text/html", buffer: Buffer.from("<script>alert(1)</script>") },
    { name: "huge.bin", mimeType: "application/zip", buffer: Buffer.alloc(1024 * 1024 + 1) },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") },
  ]);
  await expect(files.getByText("huge.bin: Files can be up to 1 MB.")).toBeVisible();
  await expect(files.getByRole("listitem")).toHaveCount(2);
  await shot(member, "attachments");
  const [download] = await Promise.all([
    member.waitForEvent("download"),
    files.getByRole("link", { name: "brief.html" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("brief.html");
  expect(await readFile(await download.path(), "utf8")).toBe("<script>alert(1)</script>");

  await files.getByRole("button", { name: "Delete notes.txt" }).click();
  await files.getByRole("button", { name: "Delete file" }).click();
  await expect(files.getByRole("listitem")).toHaveCount(1);

  // An interrupted upload says so and leaves nothing behind.
  await member.route("http://localhost:54330/**", (route) => route.abort());
  await input.setInputFiles({ name: "lost.txt", mimeType: "text/plain", buffer: Buffer.from("lost") });
  await expect(files.getByText(/^lost.txt: The upload was interrupted/)).toBeVisible();
  await member.unroute("http://localhost:54330/**");
  await expect(files.getByRole("listitem")).toHaveCount(1);
});

test("paste a screenshot, save it privately and preview media in the task", async () => {
  await member.goto(`${board}?task=WEB-3`);
  const description = member.getByRole("region", { name: "Description" });
  const files = member.getByRole("region", { name: "Attachments" });
  const edit = description.getByRole("button", { name: "Edit description" });
  const paste = () => editor(member).evaluate(async element => {
    const canvas = document.createElement("canvas");
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!)));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([blob], "shot.png", { type: "image/png" }));
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  await edit.click();
  await paste();
  await expect(editor(member).getByRole("img", { name: "Screenshot" })).toBeVisible();
  await expect(files.getByText("shot.png")).toHaveCount(0);
  await description.getByRole("button", { name: "Cancel" }).click();
  await edit.click();
  await description.getByRole("button", { name: "Edit as Markdown" }).click();
  await paste();
  await description.getByRole("button", { name: "Edit as rich text" }).click();
  await expect(editor(member).getByRole("img", { name: "Screenshot" })).toBeVisible();
  await description.getByRole("button", { name: "Save description" }).click();
  await expect(files.getByText("shot.png")).toHaveCount(1);
  await member.reload();
  const image = description.getByRole("button", { name: "Preview Screenshot" });
  await image.click();
  const preview = member.getByRole("dialog", { name: "shot.png" });
  await expect(preview.locator("img")).toHaveJSProperty("naturalWidth", 300);
  await preview.getByText("Zoom in").click();
  await member.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await files.getByText("shot.png").click();
  await expect(preview.getByRole("link", { name: "Download" })).toBeVisible();
  await member.keyboard.press("Escape");
  await edit.click();
  await expect(editor(member).getByRole("img", { name: "Screenshot" })).toHaveJSProperty("naturalWidth", 300);
  await description.getByRole("button", { name: "Cancel" }).click();

  await files.getByLabel("Files to attach").setInputFiles("tests/e2e/clip.webm");
  await files.getByRole("button", { name: "Preview clip.webm" }).click();
  const clip = member.getByRole("dialog", { name: "clip.webm" });
  const video = clip.locator("video");
  await expect(video).toHaveJSProperty("videoWidth", 64);
  const url = (await video.getAttribute("src"))!;
  const range = await viewer.request.get(url, { headers: { Range: "bytes=10-19" } });
  expect(range.status()).toBe(206);
  expect((await range.body()).length).toBe(10);
  expect((await viewer.request.get(url.replace(slug, "acme-co"))).status()).toBe(404);
  await video.evaluate(async (el: HTMLVideoElement) => { await el.play(); el.pause(); });
  await video.evaluate((el: HTMLVideoElement) => { el.currentTime = 1; });
  await expect(video).toHaveJSProperty("currentTime", 1);
  await clip.getByText("Previous").click();
  await expect(preview).toBeVisible();
  await member.keyboard.press("Escape");
});

test("a mention reaches the inbox and email, and opening the task clears it", async () => {
  // Email about notifications is off until someone asks for it.
  await admin.goto(`/w/${slug}/inbox`);
  const choice = admin.getByLabel("Also email me about new assignments and mentions");
  await expect(choice).not.toBeChecked();
  await choice.check();
  await reload(admin);
  await expect(choice).toBeChecked();

  await member.goto(`${board}?task=WEB-2`);
  const panel = member.getByRole("dialog");
  const field = panel.getByLabel("Add a comment");
  await field.pressSequentially("Please check @oli");
  const menu = panel.getByRole("listbox", { name: "People to mention" });
  await expect(menu.getByRole("option", { name: "Olive Operator" })).toBeVisible();
  // Escape closes the menu only.
  await field.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(panel).toBeVisible();
  await field.pressSequentially("v");
  await shot(member, "mention");
  await field.press("Enter");
  await expect(field).toHaveValue("Please check @Olive Operator ");
  await panel.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(panel.getByText("Please check @Olive Operator")).toBeVisible();

  const text = await email(OPERATOR, /mentioned in WEB-2/);
  expect(text).toContain("Mia Member mentioned you in Deck");
  expect(text).toContain(`${board}?task=WEB-2`);
  await admin.goto(`/w/${slug}/inbox`);
  // The other one is from being assigned earlier.
  await expect(admin.getByRole("link", { name: "Inbox 2 unread" })).toBeVisible();
  await shot(admin, "inbox");
  await admin.getByRole("link", { name: /Unread: .*assigned WEB-1 to you/ }).click();
  await expect(admin.getByRole("dialog")).toBeVisible();
  await expect(admin.getByText("2 unread")).toHaveCount(0);
  await admin.goto(`/w/${slug}/inbox`);
  await expect(admin.getByRole("link", { name: "Inbox 1 unread" })).toBeVisible();
  await admin.getByRole("link", { name: /Unread: .*mentioned you in WEB-2/ }).click();
  await expect(admin.getByRole("dialog").getByText("Please check @Olive Operator")).toBeVisible();
  await expect(admin.getByText(/\d unread/)).toHaveCount(0);
  await admin.goto(`/w/${slug}/inbox`);
  await expect(admin.getByRole("link", { name: /mentioned you in WEB-2/ })).toBeVisible();
  await expect(admin.getByText("Unread:")).toHaveCount(0);
});

test("search opens from the keyboard and finds tasks and boards", async () => {
  await member.goto(`/w/${slug}/members`);
  const search = member.getByRole("combobox", { name: "Search tasks, pages and boards" });
  await shortcut(member, "ControlOrMeta+k", search);
  await search.fill("copy");
  await expect(member.getByRole("option", { name: /Write copy/ })).toBeVisible();
  await shot(member, "search");
  await search.press("Enter");
  await expect(member).toHaveURL(/task=WEB-2/);
  await expect(member.getByRole("dialog").getByLabel("Title")).toHaveValue("Write copy");

  // Leaving through search asks before dropping unsaved text.
  const comment = member.getByRole("dialog").getByLabel("Add a comment");
  await comment.fill("Half a thought");
  member.once("dialog", (dialog) => void dialog.dismiss());
  await shortcut(member, "ControlOrMeta+k", search);
  await search.fill("fonts");
  await search.press("Enter");
  await search.press("Escape");
  await expect(search).toHaveCount(0);
  await expect(comment).toHaveValue("Half a thought");
  await expect(member).toHaveURL(/task=WEB-2/);
  await comment.fill("");

  await member.goto(`/w/${slug}/members`);
  await shortcut(member, "ControlOrMeta+k", search);
  await search.fill("zzz");
  await expect(member.getByText('Nothing matches "zzz".')).toBeVisible();
  await search.fill("website");
  await search.press("Enter");
  await expect(member).toHaveURL(new RegExp(`${board}$`));
});

test("other workspaces and signed-out visitors get no files or results", async ({ browser, request }) => {
  await member.goto(`${board}?task=WEB-1`);
  const href = (await member.getByRole("link", { name: "brief.html" }).getAttribute("href"))!;
  const outsider = await browser.newContext();
  const page = await outsider.newPage();
  // Signed out: nothing is found, and a file link leads to sign-in.
  expect((await page.request.get(`/w/${slug}/search?q=copy`)).status()).toBe(401);
  await page.goto(href);
  await expect(page).toHaveURL(/\/login/);
  await outsider.close();
  expect((await member.request.get(`/w/acme-co/search?q=a`)).status()).toBe(404);
  expect((await member.request.get(href.replace(slug, "acme-co"))).status()).toBe(404);

  expect((await request.post("/api/maintenance")).status()).toBe(401);
  expect((await request.post("/api/maintenance", { headers: { Authorization: "Bearer wrong" } })).status()).toBe(401);
  const run = await request.post("/api/maintenance", { headers: { Authorization: "Bearer end-to-end-cron-secret" } });
  expect(await run.json()).toMatchObject({ expiredUploads: 0, emails: { failed: 0 }, files: { failed: 0 } });
});

test("the theme can be switched from the sidebar and from search", async () => {
  await member.goto(board);
  const html = member.locator("html");
  await expect(card(member, "Write copy")).toHaveCSS("cursor", "pointer");
  await expect(html).toHaveClass(/light/);
  await member.getByRole("button", { name: "Switch between light and dark" }).click();
  await expect(html).toHaveClass(/dark/);
  await member.reload();
  await expect(html).toHaveClass(/dark/);
  await card(member, "Write copy").hover();
  await shot(member, "board-dark");

  const search = member.getByRole("combobox", { name: "Search tasks, pages and boards" });
  await shortcut(member, "ControlOrMeta+k", search);
  await search.fill("match system");
  await search.press("Enter");
  await expect(search).toHaveCount(0);
  await expect(html).toHaveClass(/light/);
});

test("opening a task does not put the cursor in its title", async () => {
  await member.goto(board);
  const panel = member.getByRole("dialog");
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await member.emulateMedia({ reducedMotion });
    await card(member, "Write copy").click();
    await expect(panel).toBeFocused();
    await expect(panel).toHaveCSS("translate", "none");
    await member.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  }
  await member.emulateMedia({ reducedMotion: null });
});

/** Holds every request the filter picks until the returned function is called. */
async function hold(page: Page, picks: (request: Request) => boolean): Promise<() => Promise<void>> {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/*", async (route) => {
    if (picks(route.request())) await gate;
    await route.continue();
  });
  return async () => {
    release();
    await page.unrouteAll({ behavior: "wait" });
  };
}
const asksFor = (part: string) => (request: Request) =>
  request.method() === "GET" && request.url().includes(part) && "rsc" in request.headers();
const isAction = (request: Request) => request.method() === "POST" && "next-action" in request.headers();

test("a task opens and closes without waiting for the server", async () => {
  await member.goto(board);
  const panel = member.getByRole("dialog");
  // The card is server-rendered. Its overdue label appears only after hydration.
  const task = card(member, "Fix the header");
  await expect(task).toContainText("Overdue since");
  const openNow = await hold(member, asksFor("task=WEB-1"));
  await task.click();
  await expect(panel.getByLabel("Title")).toHaveValue("Fix the header");
  await expect(panel.getByLabel("Priority")).toHaveValue("urgent");
  await expect(panel.getByText("Loading task")).toBeAttached();
  await member.waitForTimeout(500);
  await shot(member, "task-loading");
  // What is typed while the rest loads survives its arrival.
  await panel.getByLabel("Title").fill("Fix the header now");
  await openNow();
  await expect(panel.getByText("Looks good")).toBeVisible();
  await expect(panel.getByText("Loading task")).toHaveCount(0);
  await expect(panel.getByLabel("Title")).toHaveValue("Fix the header now");
  await panel.getByLabel("Title").fill("Fix the header");
  await expect(member).toHaveURL(/task=WEB-1/);

  const closeNow = await hold(member, asksFor("/b/WEB"));
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toHaveCount(0);
  await expect(card(member, "Fix the header")).toBeFocused();
  // Another task can be opened before the first has finished closing.
  await card(member, "Write copy").click();
  await expect(panel.getByLabel("Title")).toHaveValue("Write copy");
  await closeNow();
  await expect(member).toHaveURL(/task=WEB-2/);
  await expect(panel.getByText("Loading task")).toHaveCount(0);
  await expect(panel.getByLabel("Title")).toHaveValue("Write copy");
  await member.goBack();
  await expect(member).not.toHaveURL(/task=WEB-2/);
});

test("a task fills the window and shrinks back without losing what is typed", async () => {
  await member.goto(`${board}?view=board`);
  const panel = member.getByRole("dialog");
  const width = async () => (await panel.boundingBox())!.width;
  await card(member, "Fix the header").hover();
  await shot(member, "card-actions");
  await member.getByRole("button", { name: "Open WEB-1 in full view" }).click();
  await expect(member).toHaveURL(/full=1/);
  await expect(panel.getByText("Looks good")).toBeVisible();
  await expect.poll(width).toBeGreaterThan(1200);
  // Details sit beside the description.
  const [details, description] = [panel.getByLabel("Priority"), panel.getByRole("region", { name: "Description" })];
  expect((await details.boundingBox())!.x).toBeGreaterThan((await description.boundingBox())!.x + 400);
  await shot(member, "task-full");
  await member.emulateMedia({ colorScheme: "dark" });
  await shot(member, "task-full-dark");
  await member.emulateMedia({ colorScheme: null });

  // F and L are only letters in a text field.
  await panel.getByLabel("Add a comment").pressSequentially("Half full");
  await panel.getByRole("button", { name: "Edit description" }).click();
  await editor(member).pressSequentially("fluffy ");
  await panel.getByRole("button", { name: "Shrink to side panel" }).click();
  await expect.poll(width).toBeLessThan(700);
  await expect(member).not.toHaveURL(/full=1/);
  await expect(panel.getByLabel("Add a comment")).toHaveValue("Half full");
  await expect(editor(member)).toContainText("fluffy");
  await panel.getByRole("button", { name: "Cancel" }).click();
  await panel.getByLabel("Add a comment").fill("");
  await panel.getByRole("button", { name: "Open full view" }).focus();
  await member.keyboard.press("f");
  await expect(member).toHaveURL(/full=1/);
  await member.reload();
  await expect.poll(width).toBeGreaterThan(1200);
  await expect(panel.getByText("Looks good")).toBeVisible();

  await member.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(member).toHaveURL(new RegExp(`${board}\\?view=board$`));
  await expect(card(member, "Fix the header")).toBeFocused();
  await member.keyboard.press("Enter");
  await expect.poll(width).toBeLessThan(700);
  await expect(member).toHaveURL(/task=WEB-1/);
  await member.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
});

test("a copied link opens the task in full, after signing in if need be", async ({ browser }) => {
  await member.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await member.goto(`${board}?priority=urgent`);
  const copied = () =>
    member.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const read = async (type: string) => (await item!.getType(type)).text();
      return { plain: await read("text/plain"), html: await read("text/html") };
    });
  const link = new URL(`${board}?task=WEB-1&full=1`, member.url()).href;
  const expected = { plain: `WEB-1 Fix the header\n${link}`, html: expect.stringContaining(">WEB-1 Fix the header</a>") as unknown };
  const clear = () => member.evaluate(() => navigator.clipboard.writeText("nothing"));

  await card(member, "Fix the header").hover();
  await member.getByRole("button", { name: "Copy link to WEB-1" }).click();
  await expect(member.getByText("Link to WEB-1 copied")).toBeVisible();
  await expect.poll(() => copied().catch(() => null)).toEqual(expected);
  await clear();
  await card(member, "Fix the header").focus();
  await member.keyboard.press("l");
  await expect.poll(() => copied().catch(() => null)).toEqual(expected);
  await clear();
  await card(member, "Fix the header").click();
  await member.getByRole("dialog").getByRole("button", { name: "Copy link" }).click();
  await expect(member.getByRole("dialog").getByText("Link to WEB-1 copied")).toBeVisible();
  await expect.poll(() => copied().catch(() => null)).toEqual(expected);

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const visitor = await context.newPage();
  await visitor.goto(link);
  await expect(visitor).toHaveURL(/\/login\?next=/);
  const address = `member-${run}@deck.test`;
  await visitor.getByLabel("Email").fill(address);
  await visitor.getByRole("button", { name: "Email me a code" }).click();
  await visitor.getByLabel("8-digit code").fill(/code is (\d{8})/.exec(await email(address, /sign-in code/))![1]!);
  await visitor.getByRole("button", { name: "Sign in" }).click();
  await expect(visitor).toHaveURL(link);
  await expect(visitor.getByRole("dialog").getByLabel("Title")).toHaveValue("Fix the header");
  expect((await visitor.getByRole("dialog").boundingBox())!.width).toBeGreaterThan(1200);
  // Someone who is not a member gets nothing.
  expect((await visitor.goto("/w/acme-co/b/WEB?task=WEB-1&full=1"))?.status()).toBe(404);
  await context.close();
});

test("the board scrolls sideways by dragging its empty space", async () => {
  await member.setViewportSize({ width: 800, height: 800 });
  await member.goto(board);
  const area = member.locator("[data-board-scroll]");
  const left = () => area.evaluate((element) => element.scrollLeft);
  const pull = async (from: { x: number; y: number }, by: number) => {
    await member.mouse.move(from.x, from.y);
    await member.mouse.down();
    await member.mouse.move(from.x + by, from.y, { steps: 8 });
    await member.mouse.up();
  };
  await expect(card(member, "Fix the header")).toBeVisible();
  const box = (await area.boundingBox())!;
  const empty = { x: box.x + 500, y: box.y + box.height - 40 };
  await member.mouse.move(empty.x, empty.y);
  await expect(area).toHaveCSS("cursor", "grab");
  await pull(empty, -200);
  expect(await left()).toBe(200);
  await expect(area).not.toHaveAttribute("data-pulling");
  await member.mouse.move(empty.x - 100, empty.y);
  expect(await left()).toBe(200);
  // By a column's heading too.
  const heading = (await column(member, "In progress").getByRole("heading").boundingBox())!;
  await pull({ x: heading.x + 5, y: heading.y + 5 }, 150);
  expect(await left()).toBe(50);

  // A task still moves, and the board stays.
  await area.evaluate((element) => (element.scrollLeft = 0));
  await drag(member, card(member, "Write copy"), column(member, "In progress"));
  await expect(cards(member, "In progress").filter({ hasText: "Write copy" })).toHaveCount(1);
  await saved(member);
  await card(member, "Write copy").focus();
  await member.keyboard.press("[");
  await expect(cards(member, "To do").filter({ hasText: "Write copy" })).toHaveCount(1);
  await saved(member);
  await member.setViewportSize({ width: 1280, height: 800 });
});

test("new tasks and comments show at once, and come back if they cannot be saved", async () => {
  await member.goto(board);
  await shortcut(member, "c", member.getByLabel("Task title"));
  const title = member.getByLabel("Task title");
  const add = await hold(member, isAction);
  await title.fill("Quick one");
  await title.press("Enter");
  await expect(title).toHaveValue("");
  const quick = column(member, "To do").getByRole("button", { name: /Quick one/ });
  await expect(quick).toBeDisabled();
  await title.fill("Quick two");
  await title.press("Enter");
  await expect(column(member, "To do").getByRole("button", { name: /Quick two/ })).toBeDisabled();
  await add();
  await expect(quick).toBeEnabled();
  await saved(member);
  await expect(member.getByRole("button", { name: /Quick (one|two)/ })).toHaveCount(2);

  await member.route("**/*", (route) => (isAction(route.request()) ? route.abort() : route.continue()));
  await title.fill("Lost at sea");
  await title.press("Enter");
  await expect(member.getByText('"Lost at sea" was not added.')).toBeVisible();
  await expect(title).toHaveValue("Lost at sea");
  await expect(card(member, "Lost at sea")).toHaveCount(0);
  await member.unrouteAll();
  await title.press("Escape");

  await quick.click();
  const panel = member.getByRole("dialog");
  const field = panel.getByLabel("Add a comment");
  await field.fill("On it");
  const send = await hold(member, isAction);
  await field.press("ControlOrMeta+Enter");
  await expect(field).toHaveValue("");
  await expect(panel.getByRole("listitem").filter({ hasText: "On it" })).toContainText("Saving");
  await field.fill("Next thought");
  await send();
  await expect(panel.getByRole("button", { name: "Edit comment" })).toBeVisible();
  await expect(panel.getByRole("listitem").filter({ hasText: "On it" })).toHaveCount(1);
  await expect(field).toHaveValue("Next thought");
  await field.fill("");

  await member.route("**/*", (route) => (isAction(route.request()) ? route.abort() : route.continue()));
  await field.fill("Second try");
  await field.press("ControlOrMeta+Enter");
  await expect(panel.getByText("Plank could not be reached")).toBeVisible();
  await expect(field).toHaveValue("Second try");
  await member.unrouteAll();
  await field.fill("");

  // Leaves the board as the next tests expect it.
  await admin.goto(board);
  for (const name of ["Quick one", "Quick two"]) {
    await card(admin, name).click();
    await admin.getByRole("button", { name: "Delete task" }).click();
    await admin.getByRole("alertdialog").getByRole("button", { name: "Delete task" }).click();
    await expect(admin.getByRole("dialog")).toHaveCount(0);
    await expect(card(admin, name)).toHaveCount(0);
  }
});

test("pages show a skeleton while they load", async () => {
  await member.goto(board);
  await member.waitForLoadState("networkidle");
  const members = await hold(member, (request) => asksFor("/members")(request) && !("next-router-prefetch" in request.headers()));
  await member.getByRole("link", { name: "Members" }).click();
  await expect(member.getByText("Loading members")).toBeAttached();
  await members();
  await expect(member.getByRole("button", { name: "Your account" })).toBeVisible();
  await expect(member.getByText("Loading members")).toHaveCount(0);
  await member.waitForLoadState("networkidle");
  const back = await hold(member, (request) => asksFor("/b/WEB")(request) && !("next-router-prefetch" in request.headers()));
  await member.getByRole("link", { name: "Website" }).click();
  await expect(member.getByText("Loading board")).toBeAttached();
  await member.waitForTimeout(400);
  await shot(member, "board-loading");
  await back();
  await expect(card(member, "Write copy")).toBeVisible();
});

test("a viewer reads everything and has no controls", async () => {
  await viewer.goto(board);
  await expect(card(viewer, "Fix the header")).toBeVisible();
  await expect(viewer.getByRole("button", { name: /Add task|New task|Add column|Reorder|column options/ })).toHaveCount(0);
  // Otherwise nothing would happen for anyone.
  await listening(viewer);
  await viewer.locator("body").press("c");
  await expect(viewer.getByLabel("Task title")).toHaveCount(0);
  await drag(viewer, card(viewer, "Write copy"), column(viewer, "Client review"));
  await expect(cards(viewer, "To do")).toContainText(["Write copy"]);
  await card(viewer, "Fix the header").click();
  const panel = viewer.getByRole("dialog");
  await expect(panel.getByText("Looks good")).toBeVisible();
  await expect(panel.getByRole("link", { name: "brief.html" })).toBeVisible();
  await expect(panel.locator(":is(input, textarea, select):enabled")).toHaveCount(0);
  // Copy link, full view and close.
  await expect(panel.getByRole("button")).toHaveCount(3);
  await viewer.setViewportSize({ width: 390, height: 844 });
  await viewer.emulateMedia({ colorScheme: "dark" });
  await shot(viewer, "task-viewer-mobile-dark");
  await viewer.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  expect(await viewer.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(viewer, "board-viewer-mobile-dark");
  await viewer.getByRole("button", { name: "list", exact: true }).click();
  await expect(card(viewer, "Fix the header")).toBeVisible();
  expect(await viewer.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(viewer, "list-viewer-mobile-dark");
  await expect(viewer.getByRole("button", { name: /^(Rename|Add a task)| of WEB-/ })).toHaveCount(0);
  expect((await viewer.goto(`${board}/settings`))?.status()).toBe(404);
});

async function deleteImportedBoard() {
  await admin.getByRole("button", { name: "Delete board" }).click();
  await expect(admin).toHaveURL(`/w/${slug}`);
  const remaining = admin.getByRole("region", { name: "My boards" }).getByRole("link");
  await expect(remaining).toHaveCount(1);
  await expect(remaining).toHaveAttribute("href", board);
}

test("an admin imports a Plane project, matches its people, and can undo it", async () => {
  expect((await member.goto(`/w/${slug}/import`))?.status()).toBe(404);
  await admin.goto(`/w/${slug}/boards/new`);
  await admin.getByRole("link", { name: "Import a project" }).click();
  const file = admin.getByLabel("Export file");
  await file.setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(admin.getByText("That JSON does not look like a Plane export.")).toBeVisible();
  await file.setInputFiles("tests/fixtures/plane-export.json");

  // Two people are recognised by name. The third is chosen by hand.
  const pat = admin.getByLabel("Pat Partner in this workspace");
  await expect(admin.getByLabel("Mia Member in this workspace").locator("option:checked")).toContainText("Mia Member");
  await expect(admin.getByLabel("Olive Operator in this workspace").locator("option:checked")).toContainText("Olive Operator");
  await expect(pat.locator("option:checked")).toHaveText("Leave unassigned");
  await expect(admin.getByText("1 person is not matched to anyone.")).toBeVisible();
  await expect(admin.getByText("1 task will name unmatched people in the description instead.")).toBeVisible();
  await shot(admin, "import");
  const vic = await pat.locator("option", { hasText: "Vic Viewer" }).getAttribute("value");
  await pat.selectOption(vic);
  await admin.getByLabel("Mia Member in this workspace").selectOption({ label: "Leave unassigned" });
  await admin.getByLabel("Column for Client check").selectOption({ label: "Backlog" });
  await admin.getByRole("button", { name: "Import 3 tasks" }).click();
  await expect(admin.getByRole("heading", { name: "Imported 3 tasks" })).toBeVisible();
  await admin.getByRole("link", { name: "Open board" }).click();

  await expect(admin).toHaveURL(new RegExp(`/w/${slug}/b/SHOP$`));
  await expect(cards(admin, "Backlog")).toContainText(["Write the copy", "Pick a font"]);
  await expect(card(admin, "Write the copy")).not.toContainText("Assigned to");
  await expect(card(admin, "Set up checkout")).toContainText(/Assigned to Olive Operator.*Assigned to Vic Viewer/);
  await shot(admin, "imported-board");
  await card(admin, "Set up checkout").click();
  const panel = admin.getByRole("dialog");
  await expect(panel.getByText("SHOP-1", { exact: true })).toBeVisible();
  await expect(panel.getByText(/assigned:/)).toHaveCount(0);
  await expect(panel.getByText("Looks ready")).toBeVisible();
  await expect(panel.getByText("Imported", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Edit comment" })).toHaveCount(0);

  // The same file again goes to the same board and adds nothing.
  await admin.goto(`/w/${slug}/import`);
  await file.setInputFiles("tests/fixtures/plane-export.json");
  await expect(admin.getByLabel("Import into").locator("option:checked")).toHaveText("Harbor Shop (SHOP)");
  await admin.getByLabel("Column for Client check").selectOption({ label: "Backlog" });
  await admin.getByRole("button", { name: "Import 3 tasks" }).click();
  await expect(admin.getByText("3 tasks skipped, already on this board.")).toBeVisible();

  await admin.goto(`/w/${slug}/import`);
  await admin.getByRole("button", { name: /^Undo import/ }).click();
  await expect(admin.getByText(/^This deletes 3 tasks for good/)).toBeVisible();
  await admin.getByRole("button", { name: "Delete imported tasks" }).click();
  await expect(admin.getByText(/^This deletes/)).toHaveCount(0);
  await expect(admin.getByRole("button", { name: /^Undo import/ })).toHaveCount(0);
  await admin.goto(`/w/${slug}/b/SHOP`);
  await expect(admin.locator("[data-task]")).toHaveCount(0);
  await admin.goto(`/w/${slug}/b/SHOP/settings#advanced`);
  await admin.getByLabel("Type SHOP to confirm").fill("SHOP");
  await deleteImportedBoard();
});

test("an admin imports a Jira project", async () => {
  await admin.goto(`/w/${slug}/import`);
  await admin.getByLabel("Export file").setInputFiles("tests/fixtures/jira-export.csv");
  await expect(admin.getByLabel("Mia Member in this workspace").locator("option:checked")).toContainText("Mia Member");
  await admin.getByLabel("Sam Supplier in this workspace").selectOption({ label: "Vic Viewer" });
  await expect(admin.getByText("Attached files: 1")).toBeVisible();
  await admin.getByLabel("Turn issue types and epics into labels (3)").check();
  await shot(admin, "import-jira");
  await admin.getByRole("button", { name: "Import 4 tasks" }).click();
  await expect(admin.getByRole("heading", { name: "Imported 4 tasks" })).toBeVisible();
  await admin.getByRole("link", { name: "Open board" }).click();
  await expect(cards(admin, "On hold")).toContainText(["Order beans"]);
  await expect(card(admin, "Order beans")).toContainText("Opening week");
  await expect(card(admin, "Order beans")).toContainText("Assigned to Vic Viewer");
  await card(admin, "Send the invoice").click();
  const panel = admin.getByRole("dialog");
  await expect(panel.getByRole("heading", { name: "Steps" })).toBeVisible();
  await expect(panel.getByRole("link", { name: "the guide" })).toHaveAttribute("href", "https://example.com/a_%28b%29");
  await expect(panel.getByText("Paid; thanks!")).toBeVisible();
  await expect(panel.getByText("Rae Reporter", { exact: true })).toBeVisible();
  await shot(admin, "task-from-jira");

  // Leaves the workspace as the later tests expect it.
  await admin.goto(`/w/${slug}/b/PIER/settings#advanced`);
  await admin.getByLabel("Type PIER to confirm").fill("PIER");
  await deleteImportedBoard();
});

test("an import interrupted part-way continues where it stopped", async () => {
  await admin.goto(`/w/${slug}/import`);
  await admin.getByLabel("Export file").setInputFiles("tests/fixtures/plane-export.json");
  // A refused start leaves everything editable.
  await admin.getByLabel("Key", { exact: true }).fill("WEB");
  await admin.getByRole("button", { name: "Import 3 tasks" }).click();
  await expect(admin.getByText("Another board in this workspace uses that key.")).toBeVisible();
  await admin.getByLabel("Key", { exact: true }).fill("SHOP");

  // The tasks are saved, but the answer never arrives.
  let requests = 0;
  await admin.route("**/import", async (route) => {
    if (route.request().method() !== "POST" || ++requests !== 2) return route.continue();
    await route.fetch();
    await route.abort();
  });
  await admin.getByRole("button", { name: "Import 3 tasks" }).click();
  await expect(admin.getByText("Plank could not be reached.")).toBeVisible();
  await expect(admin.getByLabel("Key", { exact: true })).toBeDisabled();

  // While it runs, leaving asks first.
  let release = () => {};
  await admin.unroute("**/import");
  await admin.route("**/import", async (route) => {
    if (route.request().method() === "POST") await new Promise<void>((resolve) => (release = resolve));
    await route.continue();
  });
  await admin.getByRole("button", { name: "Continue import" }).click();
  await expect(admin.getByRole("button", { name: "Importing" })).toBeVisible();
  admin.once("dialog", (dialog) => void dialog.dismiss());
  await admin.getByRole("link", { name: "Members" }).click();
  await expect(admin).toHaveURL(/\/import$/);
  release();
  await expect(admin.getByRole("heading", { name: "Imported 3 tasks" })).toBeFocused();
  await expect(admin.getByText(/skipped/)).toHaveCount(0);
  await admin.unroute("**/import");
  await admin.goto(`/w/${slug}/b/SHOP/settings#advanced`);
  await admin.getByLabel("Type SHOP to confirm").fill("SHOP");
  await deleteImportedBoard();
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
  await admin.getByRole("tab", { name: "Advanced" }).click();
  await admin.getByLabel("Type WEB to confirm").fill("WEB");
  await admin.getByRole("button", { name: "Delete board" }).click();
  await expect(admin.getByRole("heading", { name: "No boards yet" })).toBeVisible();
  expect((await member.goto(board))?.status()).toBe(404);
});
