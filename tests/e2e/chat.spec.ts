import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { email, OPERATOR, run, shortcut, shot, signIn } from "./helpers";
import { MODEL_PORT, PORT } from "./slot";

test.describe.configure({ mode: "serial" });

const slug = `chat-${run}`;
const board = `/w/${slug}/b/WEB`;
const contexts: BrowserContext[] = [];
let admin: Page;
let member: Page;
let viewer: Page;

const panel = (page: Page) => page.getByRole("dialog", { name: "Create with AI" });
const reply = (page: Page, text: string) => panel(page).locator("[data-message]", { hasText: text });
const draft = (page: Page, title: string) => panel(page).getByRole("article", { name: `Draft: ${title}` });
const card = (page: Page, title: string) => page.locator("[data-task]", { hasText: title });
async function say(page: Page, text: string): Promise<void> {
  await panel(page).getByLabel("Message").fill(text);
  await page.keyboard.press("Enter");
}
async function setLimits(instance: string, person: string): Promise<void> {
  await admin.goto("/operator/ai");
  await admin.getByLabel(/^Whole instance/).fill(instance);
  await admin.getByLabel(/^Each person/).fill(person);
  await admin.getByLabel(/^Input price/).fill("2.5");
  await admin.getByLabel(/^Output price/).fill("10");
  await admin.getByRole("button", { name: "Save limits" }).click();
}

test.beforeAll(async ({ browser }) => {
  const open = async () => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      // The other test files sign in too, and one address may only ask for so many codes a minute.
      extraHTTPHeaders: { "x-forwarded-for": "10.0.0.5" },
    });
    contexts.push(context);
    return context.newPage();
  };
  [admin, member, viewer] = [await open(), await open(), await open()];
  await signIn(admin, OPERATOR, "Olive Operator");
  await admin.goto("/workspaces/new");
  await admin.getByLabel("Client or team name").fill("Chat");
  await admin.getByLabel("Address").fill(slug);
  await admin.getByRole("button", { name: "Create workspace" }).click();
  await expect(admin.getByRole("heading", { name: "No boards yet" })).toBeVisible();
  for (const [page, role, name] of [[member, "member", "Mia Member"], [viewer, "viewer", "Vic Viewer"]] as const) {
    const address = `${role}-${run}@chat.test`;
    await admin.goto(`/w/${slug}/members`);
    await admin.getByLabel("Email").fill(address);
    await admin.getByLabel("Role", { exact: true }).selectOption(role);
    await admin.getByRole("button", { name: "Send invitation" }).click();
    await signIn(page, address, name);
    await page.goto(/(http\S+\/invite\/\S+)/.exec(await email(address, /been invited/))![1]!);
    await page.getByRole("button", { name: "Join Chat" }).click();
    await expect(page.getByRole("heading", { name: "No boards yet" })).toBeVisible();
  }
  await admin.goto(`/w/${slug}/boards/new`);
  await admin.getByLabel("Board name").fill("Website");
  await admin.getByLabel("Key").fill("WEB");
  await admin.getByRole("button", { name: "Create board" }).click();
  await expect(admin.getByRole("region", { name: "To do", exact: true })).toBeVisible();
});
test.afterAll(() => Promise.all(contexts.map((context) => context.close())));

test("chat needs both an operator's limits and an admin's consent", async () => {
  await admin.goto(`/w/${slug}/settings#ai`);
  await expect(admin.getByText(`It goes to localhost:${MODEL_PORT}`)).toBeVisible();
  await admin.getByRole("switch", { name: /Allow chat in Plank/ }).check();
  await expect(admin.locator("[data-saving]")).toHaveCount(0);
  await member.goto(board);
  await expect(member.getByRole("region", { name: "To do", exact: true })).toBeVisible();
  await expect(member.getByRole("button", { name: "Create with AI" })).toHaveCount(0);

  await member.goto("/operator/ai");
  await expect(member.getByText("Limits and prices")).toHaveCount(0);
  await admin.goto(board);
  await admin.getByRole("button", { name: "Account" }).click();
  await admin.getByRole("menuitem", { name: "AI usage and limits" }).click();
  await expect(admin.getByRole("heading", { name: "Set the limits to start" })).toBeVisible();
  await setLimits("100", "200");
  await expect(admin.getByText(/One person's limit cannot be more/)).toBeVisible();
  await setLimits("2000", "500");
  await expect(admin.getByText("Saved.")).toBeVisible();
  await expect(admin.getByLabel(/^Each person/)).toHaveValue("500");

  await member.goto(board);
  await expect(member.getByRole("button", { name: "Create with AI" })).toBeVisible();
  await viewer.goto(board);
  await expect(viewer.getByRole("region", { name: "To do", exact: true })).toBeVisible();
  await expect(viewer.getByRole("button", { name: "Create with AI" })).toHaveCount(0);
});

test("someone drafts, edits and adds tasks", async () => {
  await member.getByRole("region", { name: "To do", exact: true }).getByRole("button", { name: /^(Add|New) task/ }).first().click();
  await member.keyboard.type("Footer links are broken");
  await member.keyboard.press("Enter");
  await expect(card(member, "Footer links are broken")).toBeVisible();
  await member.keyboard.press("Escape");
  await member.reload();

  await shortcut(member, "a", panel(member));
  await shot(member, "chat-start");
  await say(member, "Fix the footer, the pricing page and the opening hours");
  await expect(reply(member, "I drafted three tasks.")).toBeVisible();
  const footer = draft(member, "Fix the broken footer links");
  await expect(footer.getByText(/WEB-1 looks similar/)).toBeVisible();
  await expect(footer.getByText("No one called Marco is on this board.")).toBeVisible();
  await expect(member.locator("[data-task]")).toHaveCount(1);
  await shot(member, "chat-drafts");

  await footer.getByRole("button", { name: /^Edit/ }).click();
  await panel(member).getByLabel("Title").fill("Repair the footer");
  await panel(member).getByLabel("Column").selectOption("In progress");
  await shot(member, "chat-edit");
  const repair = draft(member, "Repair the footer");
  await repair.getByRole("button", { name: "Finish editing Repair the footer" }).click();
  await draft(member, "Update the opening hours").getByRole("button", { name: /^Discard/ }).click();
  await expect(panel(member).getByRole("article")).toHaveCount(2);

  await say(member, "Make them urgent");
  await expect(reply(member, "Both are urgent now.")).toBeVisible();
  await expect(panel(member).getByRole("article")).toHaveCount(2);
  await expect(repair.getByTitle("Urgent")).toBeVisible();
  await panel(member).getByRole("button", { name: "Bring back the earlier drafts" }).click();
  await expect(repair.getByTitle("High")).toBeVisible();
  // The edits by hand were sent along, and kept.
  await expect(repair.getByText("In progress")).toBeVisible();
  await repair.getByRole("button", { name: "Add Repair the footer" }).click();
  await expect(panel(member).getByRole("button", { name: "Open WEB-2" })).toBeVisible();
  await expect(member.getByRole("region", { name: "In progress", exact: true }).locator("[data-task]", { hasText: "Repair the footer" })).toBeVisible();
  await expect(card(member, "Update the opening hours")).toHaveCount(0);
  await expect(card(member, "Rewrite the pricing page")).toHaveCount(0);
});

test("drafts survive minimising, and leaving asks first", async () => {
  await panel(member).getByLabel("Message").focus();
  await member.keyboard.press("Escape");
  await expect(panel(member)).toHaveCount(0);
  await expect(member.getByRole("button", { name: "Continue drafts" })).toBeFocused();
  member.once("dialog", (dialog) => void dialog.dismiss());
  await member.getByRole("link", { name: "Assistants" }).click();
  await expect(member).toHaveURL(new RegExp(`${board}$`));
  // Looking at a task on the same board is not leaving, so nothing is asked. An unexpected question would stop these.
  await card(member, "Footer links are broken").click();
  await expect(member.getByRole("dialog").getByText("WEB-1").first()).toBeVisible();
  await member.keyboard.press("Escape");
  await expect(member.getByRole("dialog")).toHaveCount(0);
  await member.getByRole("button", { name: "Continue drafts" }).click();
  await draft(member, "Rewrite the pricing page").getByRole("button", { name: /^Add/ }).click();
  await expect(panel(member).getByRole("button", { name: "Open WEB-3" })).toBeVisible();
  await panel(member).getByRole("button", { name: "Open WEB-3" }).click();
  await expect(member.getByRole("dialog").getByText("WEB-3").first()).toBeVisible();
  await member.goto(board);
});

test("a question, a stop and a failure each leave the board alone", async () => {
  await shortcut(member, "a", panel(member));
  await say(member, "x".repeat(20_001));
  await expect(panel(member).getByRole("alert")).toContainText("This is 20,001 characters.");
  await say(member, "Something vague");
  // What the model writes is text, never markup.
  await expect(reply(member, "Which page is <b>this</b> about?")).toBeVisible();
  await say(member, "Answer slowly");
  await expect(reply(member, "Let me think")).toBeVisible();
  await panel(member).getByRole("button", { name: "Stop" }).click();
  await expect(panel(member).getByText("Stopped.")).toBeVisible();
  await say(member, "Please fail");
  await expect(panel(member).getByRole("alert")).toContainText("The AI service did not answer.");
  await shot(member, "chat-error");
  await expect(panel(member).getByRole("button", { name: "Try again" })).toBeEnabled();
  await expect(member.locator("[data-task]")).toHaveCount(3);
});

test("the chat fits a phone and dark mode", async () => {
  await member.setViewportSize({ width: 390, height: 800 });
  await member.emulateMedia({ colorScheme: "dark" });
  await member.goto(board);
  await member.getByRole("button", { name: "Create with AI" }).click();
  await say(member, "Three things");
  await expect(panel(member).getByRole("article")).toHaveCount(3);
  await member.screenshot({ path: "test-results/chat-phone-dark.png" });
  expect(await panel(member).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await panel(member).getByRole("button", { name: "Add all 3 to the board" }).click();
  await expect(panel(member).getByRole("button", { name: /^Open WEB-/ })).toHaveCount(3);
  await member.setViewportSize({ width: 1280, height: 800 });
  await member.emulateMedia({ colorScheme: "light" });
});

test("only Plank's own pages can use the chat", async () => {
  const data = { board: "WEB", today: "2026-12-27", messages: [{ role: "user", text: "Hi" }], drafts: [] };
  const post = (page: Page, origin: string) => page.request.post(`/w/${slug}/chat`, { data, headers: { origin } });
  expect((await post(member, "http://evil.test")).status()).toBe(403);
  const refused = await post(viewer, `http://localhost:${PORT}`);
  expect([refused.status(), await refused.json()]).toEqual([409, { error: "Viewers can read tasks but not create them." }]);
});

test("everyone sees their own use, and the operator sees totals", async () => {
  await member.goto(`/w/${slug}/assistants`);
  await expect(member.getByRole("heading", { name: /^Your AI use in/ })).toBeVisible();
  await expect(member.getByText(/Tasks created: 5 from chat/)).toBeVisible();
  await shot(member, "chat-usage");

  await admin.goto("/operator/ai");
  await expect(admin.getByRole("table", { name: "Chat by person" }).getByRole("row", { name: /Mia Member 5/ })).toBeVisible();
  await expect(admin.getByRole("table", { name: "Chat by workspace" })).toContainText("Chat");
  await shot(admin, "operator-ai");
  await admin.emulateMedia({ colorScheme: "dark" });
  await shot(admin, "operator-ai-dark");
  await admin.emulateMedia({ colorScheme: "light" });
  await admin.getByRole("button", { name: "Show table" }).click();
  await expect(admin.getByRole("cell", { name: /^1 / }).first()).toBeVisible();
});

test("board memory can be edited directly and updated from AI suggestions", async () => {
  await member.goto(board);
  await shortcut(member, "a", panel(member));
  await panel(member).getByRole("button", { name: "Board memory", exact: true }).click();
  await panel(member).getByRole("textbox", { name: "Board memory" }).fill("- Stack: Next.js and PostgreSQL");
  await panel(member).getByRole("button", { name: "Save memory" }).click();
  await expect(panel(member).getByText("Board memory saved.")).toBeVisible();

  await member.reload();
  await shortcut(member, "a", panel(member));
  await panel(member).getByRole("button", { name: "Board memory", exact: true }).click();
  await expect(panel(member).getByRole("textbox", { name: "Board memory" })).toHaveValue("- Stack: Next.js and PostgreSQL");
  await panel(member).getByRole("button", { name: "Back to chat" }).click();

  await say(member, "Please remember that deployments happen every Friday");
  await expect(reply(member, "I suggested a note for board memory.")).toBeVisible();
  const suggestion = panel(member).getByRole("region", { name: "Suggested board memory" });
  await expect(suggestion.getByText("Deployments happen every Friday")).toBeVisible();
  await suggestion.getByRole("button", { name: "Edit memory note" }).click();
  await suggestion.getByRole("textbox", { name: "Memory note" }).fill("Deployments happen every Friday at 15:00");
  await suggestion.getByRole("button", { name: "Save to memory" }).click();
  await expect(suggestion.getByRole("button", { name: "Save to memory" })).toHaveCount(0);

  await member.reload();
  await shortcut(member, "a", panel(member));
  await panel(member).getByRole("button", { name: "Board memory", exact: true }).click();
  await expect(panel(member).getByRole("textbox", { name: "Board memory" })).toHaveValue(
    "- Stack: Next.js and PostgreSQL\n- Deployments happen every Friday at 15:00",
  );

  await admin.goto(`/w/${slug}/b/WEB/settings#memory`);
  await expect(admin.getByRole("textbox", { name: "Board memory" })).toHaveValue(
    "- Stack: Next.js and PostgreSQL\n- Deployments happen every Friday at 15:00",
  );
});

test("the limit stops the chat and says when it returns", async () => {
  // Less than one request holds, but more than was used.
  await setLimits("100", "100");
  await expect(admin.getByText("Saved.")).toBeVisible();
  await member.goto(board);
  await shortcut(member, "a", panel(member));
  await say(member, "ế".repeat(19_500));
  await expect(panel(member).getByRole("alert")).toContainText("There is not enough of your AI allowance left this month");
  await expect(panel(member).getByRole("alert")).toContainText("It starts again on 1 ");
});
