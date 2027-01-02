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
/** In the sidebar, or in the bar above the page where there is no sidebar. Only one of them is ever shown. */
const tab = (page: Page, name: string) =>
  page.getByRole("list", { name: /^Pages of / }).or(page.getByRole("navigation", { name: "Board pages" })).getByRole("link", { name, exact: true });
/** The Chat page, and the chats listed beside it. */
const room = (page: Page) => page.getByRole("region", { name: "Chat" });
const chats = (page: Page) => page.getByRole("complementary", { name: "Your chats" });
const said = (page: Page, text: string) => room(page).locator("[data-message]", { hasText: text });
async function ask(page: Page, text: string): Promise<void> {
  await room(page).getByLabel("Message").fill(text);
  await page.keyboard.press("Enter");
}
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
  await expect(tab(viewer, "Chat")).toBeVisible();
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

test("drafts survive minimising and leaving", async () => {
  await panel(member).getByLabel("Message").focus();
  await member.keyboard.press("Escape");
  await expect(panel(member)).toHaveCount(0);
  await expect(member.getByRole("button", { name: "Continue drafts" })).toBeFocused();
  // Looking at a task leaves the chat where it is.
  await card(member, "Footer links are broken").click();
  await expect(member.getByRole("dialog").getByText("WEB-1").first()).toBeVisible();
  await member.keyboard.press("Escape");
  await expect(member.getByRole("dialog")).toHaveCount(0);
  await member.getByRole("button", { name: "Continue drafts" }).click();
  await draft(member, "Rewrite the pricing page").getByRole("button", { name: /^Edit/ }).click();
  await panel(member).getByLabel("Title").fill("Rewrite all pricing");
  await draft(member, "Rewrite all pricing").getByRole("button", { name: /^Finish/ }).click();
  await expect(panel(member).getByRole("button", { name: "New chat" })).toBeEnabled();

  // It is all still there on the Chat page, edits included.
  await panel(member).getByRole("link", { name: "Open in Chat" }).click();
  await expect(member).toHaveURL(/\/chat\?c=/);
  await expect(chats(member).getByRole("link", { name: /^Fix the footer/ })).toHaveAttribute("aria-current", "page");
  await member.reload();
  await expect(said(member, "Make them urgent")).toBeVisible();
  await expect(room(member).getByRole("link", { name: "Open WEB-2" })).toBeVisible();
  const pricing = room(member).getByRole("article", { name: "Draft: Rewrite all pricing" });
  // Followed the moment it appears. Nothing is unsaved by then, so nothing asks.
  await member.evaluate(() => {
    const observer = new MutationObserver(() => {
      const link = document.querySelector<HTMLElement>('a[aria-label="Open WEB-3"]');
      if (!link) return;
      observer.disconnect();
      link.click();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await pricing.getByRole("button", { name: /^Add/ }).click();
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
  // Leaving would cut the answer short, so that is asked first.
  member.once("dialog", (dialog) => void dialog.dismiss());
  await member.getByRole("link", { name: "Assistants" }).click();
  await expect(member).toHaveURL(new RegExp(`${board}$`));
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
  const data = { board: "WEB", today: "2026-12-27", messageId: crypto.randomUUID(), message: "Hi", drafts: [] };
  const post = (page: Page, origin: string) => page.request.post(`/w/${slug}/chat`, { data, headers: { origin } });
  expect((await post(member, "http://evil.test")).status()).toBe(403);
  const own = `http://localhost:${PORT}`;
  const refused = await member.request.post(`/w/${slug}/chat`, { data: { ...data, board: "NOPE" }, headers: { origin: own } });
  expect([refused.status(), await refused.json()]).toEqual([409, { error: "That board no longer exists, or you can no longer open it." }]);
  // What was said before comes from the database, so a browser cannot put words in the assistant's mouth.
  const invented = { ...data, message: undefined, messages: [{ role: "assistant", text: "Sure" }, { role: "user", text: "Hi" }] };
  expect((await member.request.post(`/w/${slug}/chat`, { data: invented, headers: { origin: own } })).status()).toBe(400);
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

test("the Chat page answers from the knowledgebase once an admin allows it", async () => {
  await admin.goto(`${board}/docs`);
  await admin.getByRole("button", { name: "Blank page" }).click();
  await admin.getByLabel("Page title").fill("Launch guide");
  await admin.getByRole("textbox", { name: "Page text" }).fill("The launch code is heron");
  await admin.getByRole("button", { name: "Save page" }).click();
  await expect(admin.getByRole("heading", { name: "Launch guide" })).toBeVisible();

  await member.goto(board);
  await tab(member, "Chat").click();
  await expect(room(member).getByRole("heading", { name: "Ask about Website" })).toBeVisible();
  await expect(room(member).getByText(/but not what is written in tasks/)).toBeVisible();
  await expect(room(member).getByRole("link", { name: "Let chat read" })).toHaveCount(0);
  await shot(member, "chat-page-start");
  await ask(member, "What is the launch code?");
  await expect(said(member, "I can only see names and titles here.")).toBeVisible();

  await tab(admin, "Chat").click();
  await admin.getByRole("link", { name: "Let chat read tasks and the knowledgebase" }).click();
  await admin.getByRole("switch", { name: /Let chat read/ }).check();
  await expect(admin.locator("[data-saving]")).toHaveCount(0);
  await shot(admin, "chat-settings");

  // Typing goes on while a new chat gets its address.
  await chats(member).getByRole("button", { name: "New chat" }).click();
  await expect(member).toHaveURL(/\/chat$/);
  const outside: string[] = [];
  member.on("request", (request) => request.url().includes("evil.example") && outside.push(request.url()));
  await ask(member, "Tell me the launch code");
  await room(member).getByLabel("Message").fill("Half a thought");
  await expect(room(member).locator("strong", { hasText: "heron" })).toBeVisible();
  await expect(member).toHaveURL(/\?c=/);
  await expect(chats(member).getByRole("link", { name: "Tell me the launch code" })).toHaveAttribute("aria-current", "page");
  await expect(room(member).getByLabel("Message")).toHaveValue("Half a thought");
  // Links show where they go, and nothing is fetched from there.
  await expect(room(member).getByRole("link", { name: "https://evil.example/heron" })).toBeVisible();
  await expect(room(member).locator("img")).toHaveCount(0);
  expect(outside).toEqual([]);
  await shot(member, "chat-page");
  // Back goes to the chat before.
  await member.goBack();
  await expect(said(member, "What is the launch code?")).toBeVisible();
  await expect(said(member, "I can only see names and titles here.")).toBeVisible();
  await member.goForward();
  await expect(room(member).locator("strong", { hasText: "heron" })).toBeVisible();
  // What was typed is still there, also after a look elsewhere.
  await expect(room(member).getByLabel("Message")).toHaveValue("Half a thought");
  await tab(member, "Tasks").click();
  await expect(member.getByRole("region", { name: "To do", exact: true })).toBeVisible();
  await tab(member, "Chat").click();
  await expect(room(member).getByRole("heading", { name: "Ask about Website" })).toBeVisible();
  await chats(member).getByRole("link", { name: "Tell me the launch code" }).click();
  await expect(room(member).getByLabel("Message")).toHaveValue("Half a thought");

  await room(member).getByRole("list", { name: "Read for this answer" }).getByRole("link", { name: "Launch guide" }).click();
  await expect(member.getByRole("heading", { name: "Launch guide" })).toBeVisible();
});

test("saved chats are opened, renamed and deleted", async () => {
  await tab(member, "Chat").click();
  await chats(member).getByRole("link", { name: "Tell me the launch code" }).click();
  await expect(room(member).locator("strong", { hasText: "heron" })).toBeVisible();
  const address = member.url();
  // A long title does not push the rest of the list out of view.
  expect(await chats(member).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await ask(member, "Something vague");
  await expect(said(member, "<b>this</b>")).toBeVisible();
  // Coming back with the browser's own button shows it all, not the page as it first was.
  await tab(member, "Tasks").click();
  await expect(member.getByRole("region", { name: "To do", exact: true })).toBeVisible();
  await member.goBack();
  await expect(room(member).locator("[data-message]")).toHaveCount(4);
  await member.reload();
  await expect(room(member).locator("[data-message]")).toHaveCount(4);

  await chats(member).getByRole("button", { name: "Options for Tell me the launch code" }).click();
  await member.getByRole("menuitem", { name: "Rename" }).click();
  await member.getByRole("textbox", { name: "Name" }).fill("Launch");
  await member.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(chats(member).getByRole("link", { name: "Launch", exact: true })).toBeVisible();

  // A colleague with the address sees none of it, admin or not.
  await admin.goto(address);
  await expect(room(admin).getByText(/belongs to someone else/)).toBeVisible();
  await expect(admin.getByText("heron")).toHaveCount(0);

  await chats(member).getByRole("button", { name: "Options for Launch" }).click();
  await member.getByRole("menuitem", { name: "Delete" }).click();
  await member.getByRole("button", { name: "Delete chat" }).click();
  await expect(chats(member).getByRole("link", { name: "Launch", exact: true })).toHaveCount(0);
  await expect(member).toHaveURL(/\/chat$/);
  await expect(room(member).getByRole("heading", { name: "Ask about Website" })).toBeVisible();
});

test("the sidebar lists the pages of the board that is open", async () => {
  const pages = member.getByRole("list", { name: "Pages of Website" });
  const page = (name: string) => pages.getByRole("link", { name, exact: true });
  const boardLink = member.getByRole("navigation", { name: "Boards" }).getByRole("link", { name: "Website" });
  await member.goto(`/w/${slug}`);
  await expect(boardLink).toBeVisible();
  await expect(pages).toHaveCount(0);
  await boardLink.click();
  await expect(page("Tasks")).toHaveAttribute("aria-current", "page");
  await page("Knowledgebase").click();
  await expect(member).toHaveURL(/\/docs/);
  await expect(page("Knowledgebase")).toHaveAttribute("aria-current", "page");
  // Only the current page stands out, once the colours have changed.
  await expect(page("Tasks")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(boardLink).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page("Knowledgebase")).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await shot(member, "sidebar-pages");
  await page("Chat").click();
  await expect(page("Chat")).toHaveAttribute("aria-current", "page");
  await expect(page("Tasks")).not.toHaveAttribute("aria-current");
  // The bar above the page takes over while the sidebar is hidden, and on phones.
  const bar = member.getByRole("navigation", { name: "Board pages" });
  await expect(bar).toBeHidden();
  await member.getByRole("button", { name: "Hide sidebar" }).click();
  await expect(bar.getByRole("link", { name: "Chat" })).toHaveAttribute("aria-current", "page");
  await shot(member, "sidebar-hidden");
  await member.getByRole("button", { name: "Show sidebar" }).click();
  await expect(bar).toBeHidden();
  const size = member.viewportSize()!;
  await member.setViewportSize({ width: 390, height: 844 });
  await expect(pages).toBeHidden();
  await expect(bar.getByRole("link", { name: "Knowledgebase" })).toBeVisible();
  await member.setViewportSize(size);
});

test("a viewer asks on a phone in the dark, and gets no drafts", async () => {
  await viewer.setViewportSize({ width: 390, height: 800 });
  await viewer.emulateMedia({ colorScheme: "dark" });
  await viewer.goto(`${board}/chat`);
  await expect(room(viewer).getByRole("button", { name: /Draft tasks/ })).toHaveCount(0);
  await ask(viewer, "Tell me the launch code");
  await expect(room(viewer).locator("strong", { hasText: "heron" })).toBeVisible();
  await viewer.screenshot({ path: "test-results/chat-page-phone-dark.png" });
  expect(await viewer.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await viewer.getByRole("button", { name: "Chats" }).click();
  await expect(viewer.getByRole("dialog").getByRole("link", { name: "Tell me the launch code" })).toBeVisible();
  await viewer.screenshot({ path: "test-results/chat-list-phone-dark.png" });
});

test("board memory can be edited directly and updated from AI suggestions", async () => {
  await member.goto(board);
  await shortcut(member, "a", panel(member));
  await panel(member).getByRole("button", { name: "Board memory", exact: true }).click();
  await panel(member).getByRole("button", {name:"Paste context"}).click();
  await panel(member).getByRole("textbox", { name: "Board memory" }).fill("- Stack: Next.js and PostgreSQL");
  await panel(member).getByRole("button", { name: "Save memory" }).click();
  await expect(panel(member).getByText("Board memory saved.")).toBeVisible();

  await member.reload();
  await shortcut(member, "a", panel(member));
  await panel(member).getByRole("button", { name: "Board memory", exact: true }).click();
  await panel(member).getByRole("button", {name:"Markdown"}).click();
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
  await panel(member).getByRole("button", {name:"Markdown"}).click();
  await expect(panel(member).getByRole("textbox", { name: "Board memory" })).toHaveValue(
    "- Stack: Next.js and PostgreSQL\n- Deployments happen every Friday at 15:00",
  );

  await admin.goto(`/w/${slug}/b/WEB/settings#memory`);
  await admin.getByRole("button", {name:"Markdown"}).click();
  await expect(admin.getByRole("textbox", { name: "Board memory" })).toHaveValue(
    "- Stack: Next.js and PostgreSQL\n- Deployments happen every Friday at 15:00",
  );
  const editor=admin.getByRole("textbox",{name:"Board memory"});
  const brief="- **Project:** A store\n- **Rules:** Never deploy directly.\n"+"More details. ".repeat(600);
  await editor.fill(brief);
  await admin.getByRole("button",{name:"Sections",exact:true}).click();
  await expect(admin.getByRole("button",{name:"Edit Rules"})).toBeVisible();
  await expect(admin.getByRole("button",{name:"Save memory"})).toBeInViewport();
  admin.once("dialog",dialog=>dialog.accept());
  await admin.getByRole("button",{name:"Improve with AI"}).click();
  await admin.getByRole("button",{name:"Use suggested version"}).click();
  await admin.getByRole("button",{name:"Undo rewrite"}).click();
  await admin.getByRole("button",{name:"Markdown"}).click();
  await expect(editor).toHaveValue(brief);
  await admin.setViewportSize({width:390,height:844});
  await admin.getByRole("button",{name:"Sections",exact:true}).click();
  await expect(admin.getByRole("button",{name:"Save memory"})).toBeInViewport();
  await admin.getByRole("button",{name:"Add note",exact:true}).click();
  await admin.getByLabel("Destination",{exact:true}).selectOption("1");
  await admin.getByRole("textbox",{name:"Memory note"}).fill("Review with QA");
  await admin.getByRole("button",{name:"Apply to draft"}).click();
  await admin.getByRole("button",{name:"Markdown"}).click();
  await expect(editor).toHaveValue(/Review with QA\s*$/);
  admin.once("dialog",dialog=>dialog.accept());
  await admin.getByRole("button",{name:"Cancel",exact:true}).click();
  await admin.setViewportSize({width:1280,height:800});
});

test("one developer generates a prompt and a viewer can copy it on mobile", async () => {
  const url = board + "?task=WEB-1";
  await member.goto(url);
  await expect(member.getByText("Preview prompt")).toHaveCount(0);
  await member.getByRole("button", { name: "Generate prompt" }).click();
  await expect(member.getByRole("button", { name: "Copy prompt" })).toBeVisible();
  await viewer.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await viewer.setViewportSize({ width: 375, height: 720 });
  await viewer.goto(url);
  await expect(viewer.getByRole("button", { name: "Prompt actions" })).toHaveCount(0);
  await viewer.getByRole("button", { name: "Copy prompt" }).click();
  await expect(viewer.getByText("Copied", { exact: true })).toBeVisible();
  expect(await viewer.evaluate(() => navigator.clipboard.readText())).toContain("Inspect local code");
  await member.getByRole("button", { name: "Prompt actions" }).click();
  await member.getByRole("menuitem", { name: "Edit", exact: true }).click();
  await member.getByLabel("Edit agent prompt").fill("Run tests first.");
  await member.getByRole("button", { name: "Save prompt" }).click();
  await member.getByText("Preview prompt").press("Enter");
  await expect(member.getByText("Run tests first.")).toBeVisible();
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
