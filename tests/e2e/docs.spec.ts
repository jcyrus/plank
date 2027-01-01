import { type Browser, expect, type Page, test } from "@playwright/test";
import { email, OPERATOR, run, shortcut, shot, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });
// Keep this suite's sign-ins in their own per-client email-code window.
const extraHTTPHeaders = { "x-forwarded-for": "10.0.0.26" };

const slug = `docs-${run}`;
const board = `/w/${slug}/b/WEB`;
const docs = `${board}/docs`;
let admin: Page;
let client: Page;
const open = async (browser: Browser) => (await browser.newContext({ extraHTTPHeaders })).newPage();
const tree = (page: Page) => page.getByRole("navigation", { name: "Pages", exact: true });
/** In the sidebar, or in the bar above the page where there is no sidebar. Only one of them is ever shown. */
const tab = (page: Page, name: string) =>
  page.getByRole("list", { name: /^Pages of / }).or(page.getByRole("navigation", { name: "Board pages" })).getByRole("link", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, level: 1 });
async function option(page: Page, title: string, name: string | RegExp): Promise<void> {
  await tree(page).getByRole("link", { name: title }).hover();
  await tree(page).getByRole("button", { name: `Options for ${title}` }).click();
  await page.getByRole("menuitem", { name }).click();
}

test.beforeAll(async ({ browser }) => {
  admin = await open(browser);
  await signIn(admin, OPERATOR, "Olive Operator");
  await admin.goto("/workspaces/new");
  await admin.getByLabel("Client or team name").fill("Docs");
  await admin.getByLabel("Address").fill(slug);
  await admin.getByRole("button", { name: "Create workspace" }).click();
  await admin.getByRole("link", { name: "Create board" }).click();
  await admin.getByLabel("Board name").fill("Website");
  await admin.getByRole("button", { name: "Create board" }).click();
  await expect(admin).toHaveURL(new RegExp(`${board}$`));
});

test("a page starts from a template, is edited and survives a reload", async () => {
  await expect(tab(admin, "Tasks")).toHaveAttribute("aria-current", "page");
  await tab(admin, "Knowledgebase").click();
  await expect(tab(admin, "Knowledgebase")).toHaveAttribute("aria-current", "page");
  await shot(admin, "docs-empty");
  await admin.getByRole("button", { name: /^Onboarding/ }).click();
  const title = admin.getByLabel("Page title");
  await expect(title).toBeFocused();
  await title.fill("Team onboarding");
  const text = admin.getByRole("textbox", { name: "Page text" });
  await expect(text).toContainText("Start here");
  await shot(admin, "docs-editor");
  await text.press("ControlOrMeta+Home");
  await admin.keyboard.type("Zebra ");
  await admin.getByRole("button", { name: "Save page" }).click();
  await expect(heading(admin, "Team onboarding")).toBeVisible();
  await admin.reload();
  // The address no longer asks for the editor.
  await expect(title).toHaveCount(0);
  await expect(admin.getByRole("heading", { name: "Zebra Start here" })).toBeVisible();
  await expect(admin.getByText(/^Updated .* by Olive Operator$/)).toBeVisible();
  await shot(admin, "docs-page");
});

test("pages nest, move and are found from search", async () => {
  await option(admin, "Team onboarding", "Add a page inside");
  await admin.getByLabel("Page title").fill("Style guide");
  await admin.getByLabel("Page title").press("ControlOrMeta+Enter");
  await expect(heading(admin, "Style guide")).toBeVisible();
  await expect(admin.getByRole("navigation", { name: "Pages above this one" }).getByRole("link", { name: "Team onboarding" })).toBeVisible();

  await admin.getByRole("button", { name: "New page" }).click();
  await admin.getByLabel("Page title").fill("Project spec");
  await admin.getByRole("button", { name: "Save page" }).click();
  await expect(heading(admin, "Project spec")).toBeVisible();
  const names = () => tree(admin).getByRole("link").allTextContents();
  await expect.poll(names).toEqual(["Team onboarding", "Style guide", "Project spec"]);
  await option(admin, "Project spec", "Move up");
  await expect.poll(names).toEqual(["Project spec", "Team onboarding", "Style guide"]);
  await option(admin, "Style guide", "Move to");
  await admin.getByLabel("Put it inside").selectOption({ label: "Project spec" });
  await admin.getByRole("button", { name: "Move", exact: true }).click();
  await expect.poll(names).toEqual(["Project spec", "Style guide", "Team onboarding"]);

  const search = admin.getByRole("combobox", { name: "Search tasks, pages and boards" });
  await shortcut(admin, "ControlOrMeta+k", search);
  await search.fill("zebra");
  await expect(admin.getByRole("option", { name: /Team onboarding/ })).toBeVisible();
  await search.press("Enter");
  await expect(heading(admin, "Team onboarding")).toBeVisible();
});

test("leaving unsaved text asks first, and a stale save is not lost", async () => {
  await admin.getByRole("button", { name: "Edit page" }).click();
  const text = admin.getByRole("textbox", { name: "Page text" });
  await expect(text).toBeFocused();
  await admin.keyboard.type("My ending");
  admin.once("dialog", (dialog) => void dialog.dismiss());
  await tab(admin, "Tasks").click();
  await expect(text).toContainText("My ending");

  const other = await admin.context().newPage();
  await other.goto(admin.url());
  await other.getByRole("button", { name: "Edit page" }).click();
  await other.getByLabel("Page title").fill("Welcome aboard");
  await other.getByRole("button", { name: "Save page" }).click();
  await expect(heading(other, "Welcome aboard")).toBeVisible();
  await other.close();

  await admin.getByRole("button", { name: "Save page" }).click();
  await expect(admin.getByRole("region", { name: "Edit page" }).getByRole("alert")).toContainText("Welcome aboard");
  await expect(text).toContainText("My ending");
  await admin.getByRole("button", { name: "Replace theirs with mine" }).click();
  // Only the text was changed here, so their new title stays.
  await expect(heading(admin, "Welcome aboard")).toBeVisible();
  await expect(admin.getByText("My ending")).toBeVisible();
  await option(admin, "Welcome aboard", "Rename");
  await admin.getByRole("dialog").getByLabel("Title").fill("Team onboarding");
  await admin.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(heading(admin, "Team onboarding")).toBeVisible();
});

test("a rename while editing is no conflict, and Back does not lose text", async () => {
  await admin.getByRole("button", { name: "Edit page" }).click();
  const text = admin.getByRole("textbox", { name: "Page text" });
  await expect(text).toBeFocused();
  await admin.keyboard.type(" Kept words");
  await option(admin, "Team onboarding", "Rename");
  await admin.getByRole("dialog").getByLabel("Title").fill("Handbook");
  await admin.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(admin.getByLabel("Page title")).toHaveValue("Handbook");
  await expect(text).toContainText("Kept words");
  await admin.getByRole("button", { name: "Save page" }).click();
  await expect(heading(admin, "Handbook")).toBeVisible();
  await expect(admin.getByRole("button", { name: "Edit page" })).toBeFocused();
  await option(admin, "Handbook", "Rename");
  await admin.getByRole("dialog").getByLabel("Title").fill("Team onboarding");
  await admin.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(heading(admin, "Team onboarding")).toBeVisible();

  await tree(admin).getByRole("link", { name: "Style guide" }).click();
  await expect(heading(admin, "Style guide")).toBeVisible();
  await admin.getByRole("button", { name: "Edit page" }).click();
  await expect(text).toBeFocused();
  await admin.keyboard.type("Half a thought");
  const kept = () => admin.evaluate(() => Object.keys(sessionStorage).some((key) => key.startsWith("plank:page-draft:")));
  await expect.poll(kept).toBe(true);
  await admin.goBack();
  await expect(heading(admin, "Team onboarding")).toBeVisible();
  await admin.goForward();
  await expect(admin.getByText("You have unsaved changes to this page.")).toBeVisible();
  await admin.getByRole("button", { name: "Continue editing" }).click();
  await expect(text).toContainText("Half a thought");
  await admin.getByRole("button", { name: "Save page" }).click();
  await expect(admin.getByRole("button", { name: "Edit page" })).toBeVisible();
  await expect(admin.getByText("Half a thought")).toBeVisible();
  expect(await kept()).toBe(false);
});

test("a guest sees only what is shared", async ({ browser }) => {
  const address = `docs-guest-${run}@client.test`;
  await admin.goto(`${board}/settings#access`);
  await admin.getByLabel("Email", { exact: true }).fill(address);
  await admin.getByRole("button", { name: "Send invitation" }).click();
  const link = /(http\S+\/invite\/\S+)/.exec(await email(address, /invited to a board/))![1]!;
  client = await open(browser);
  await signIn(client, address, "Chris Client");
  await client.goto(link);
  await client.getByRole("button", { name: "Join Website" }).click();
  await expect(client).toHaveURL(new RegExp(`${board}$`));
  await tab(client, "Knowledgebase").click();
  await expect(client.getByText("Nothing has been shared with you here yet.")).toBeVisible();

  await admin.goto(docs);
  await option(admin, "Style guide", "Share with guests");
  await admin.getByRole("button", { name: "Share page" }).click();
  await expect(tree(admin).getByLabel("Shared with guests")).toBeVisible();
  const internal = new URL((await tree(admin).getByRole("link", { name: "Project spec" }).getAttribute("href"))!, admin.url()).pathname;

  await client.goto(docs);
  await expect(heading(client, "Style guide")).toBeVisible();
  await expect(tree(client).getByRole("link")).toHaveCount(1);
  await expect(client.getByRole("button", { name: /Edit page|New page|Options for/ })).toHaveCount(0);
  await expect(client.getByText("Project spec")).toHaveCount(0);
  expect((await client.goto(internal))?.status()).toBe(404);
  expect((await client.goto(`${docs}/archive`))?.status()).toBe(404);
  expect(await (await client.request.get(`/w/${slug}/search?q=zebra`)).json()).toEqual({ tasks: [], pages: [] });
});

test("archiving takes the pages inside along, and deleting is final", async () => {
  await admin.goto(docs);
  await option(admin, "Project spec", "Archive");
  await expect(admin.getByText("The page inside it is archived too.")).toBeVisible();
  await admin.getByRole("button", { name: "Archive page" }).click();
  await expect(heading(admin, "Team onboarding")).toBeVisible();
  await admin.getByRole("link", { name: "Archived pages" }).click();
  await admin.getByRole("link", { name: /^Project spec/ }).click();
  await admin.getByRole("button", { name: "Restore" }).click();
  await expect(tree(admin).getByRole("link", { name: "Style guide" })).toBeVisible();

  await option(admin, "Style guide", "Archive");
  await admin.getByRole("button", { name: "Archive page" }).click();
  await expect(tree(admin).getByRole("link", { name: "Style guide" })).toHaveCount(0);
  await admin.getByRole("link", { name: "Archived pages" }).click();
  await admin.getByRole("link", { name: /^Style guide/ }).click();
  await admin.getByRole("button", { name: "Delete", exact: true }).click();
  await admin.getByRole("button", { name: "Delete page" }).click();
  await expect(admin).toHaveURL(new RegExp(`${docs}/archive$`));
  await expect(admin.getByText("Archive is empty")).toBeVisible();
});

test("the knowledgebase fits a phone and dark mode", async () => {
  await admin.setViewportSize({ width: 375, height: 812 });
  await admin.goto(docs);
  await admin.getByRole("button", { name: "Pages", exact: true }).click();
  await expect(admin.getByRole("dialog").getByRole("link", { name: "Team onboarding" })).toBeVisible();
  await shot(admin, "docs-mobile-pages");
  await admin.getByRole("dialog").getByRole("link", { name: "Team onboarding" }).click();
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  await expect(heading(admin, "Team onboarding")).toBeVisible();
  expect(await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(admin, "docs-mobile");
  await admin.goto(board);
  await expect(admin.getByRole("heading", { name: "Website" })).toBeVisible();
  await shot(admin, "board-tabs-mobile");
  await admin.setViewportSize({ width: 1280, height: 720 });
  await admin.evaluate(() => localStorage.setItem("theme", "dark"));
  await admin.goto(docs);
  // Restoring Project spec put it last.
  await expect(heading(admin, "Team onboarding")).toBeVisible();
  await shot(admin, "docs-dark");
  await admin.goto(board);
  await shot(admin, "board-tabs");
});

test("a long title leaves room for the page's options", async () => {
  await admin.setViewportSize({ width: 1280, height: 720 });
  await admin.goto(docs);
  const title = "Everything a new designer or developer needs to read in the first week";
  await admin.getByRole("button", { name: "New page" }).click();
  await admin.getByLabel("Page title").fill(title);
  await admin.getByRole("button", { name: "Save page" }).click();
  await expect(heading(admin, title)).toBeVisible();
  const fits = await tree(admin).evaluate((nav) => {
    const edge = nav.getBoundingClientRect().right;
    return [...nav.querySelectorAll("a, button")].every((one) => one.getBoundingClientRect().right <= edge + 1);
  });
  expect(fits).toBe(true);
});
