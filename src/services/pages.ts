import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { generateKeyBetween } from "fractional-indexing";
import { z } from "zod";
import { pageColumns, pageKind, pages, users } from "@/lib/db/schema";
import type { WorkspaceContext } from "@/lib/db/tenant";
import { depthOf, heightOf, MAX_DEPTH, type PageSummary, subtreeOf } from "@/lib/page-tree";
import { boardRole, effectiveRole } from "./access";
import { UserError } from "./errors";
import { positionFor, takeTurns } from "./ordering";

/* The knowledgebase: documents that stay on a board. Guests only ever read the ones shared with them. */

const MAX_PAGES = 1000;
/** Nobody would see it there, yet search would find it. */
const NO_TEXT = "A table has no text besides its cells.";
const GONE = "That page no longer exists, or you can no longer open it.";

const title = z.string().trim().min(1, "Enter a title.").max(200, "Use 200 characters or fewer for the title.");
const body = z
  .string()
  .max(100_000, "Use 100,000 characters or fewer.")
  .transform((text) => text.replace(/\r\n/g, "\n"));

export const newPageInput = z.object({ boardId: z.uuid(), parentId: z.uuid().nullable(), title, body: body.default(""), kind: z.enum(pageKind.enumValues).optional() });
export const pageInput = z.object({ pageId: z.uuid() });
export const renamePageInput = pageInput.extend({ title });
export const savePageInput = renamePageInput.extend({ body, version: z.int().positive() });
export const sharePageInput = pageInput.extend({ shared: z.boolean() });
export const movePageInput = pageInput.extend({
  parentId: z.uuid().nullable(),
  aboveId: z.uuid().nullable(),
  belowId: z.uuid().nullable(),
});

export interface PageDetail extends PageSummary {
  body: string;
  version: number;
  archived: boolean;
  updatedAt: Date;
  /** Null for guests, and once that person has left. */
  updatedBy: string | null;
}

/** Current pages in order. A page whose parent is not in the list is shown at the top, without saying why. */
export async function listPages({ db, workspace }: WorkspaceContext, boardId: string): Promise<PageSummary[]> {
  const found = await db
    .select({ id: pages.id, parentId: pages.parentId, title: pages.title, kind: pages.kind, shared: pages.sharedWithGuests })
    .from(pages)
    .where(and(eq(pages.workspaceId, workspace.id), eq(pages.boardId, boardId), isNull(pages.archivedAt)))
    .orderBy(asc(pages.position), asc(pages.id));
  const ids = new Set(found.map(({ id }) => id));
  return found.map((page) => ({ ...page, parentId: page.parentId && ids.has(page.parentId) ? page.parentId : null }));
}

export interface ArchivedPage {
  id: string;
  title: string;
  archivedAt: Date;
}

/** Archived pages, newest first. Ones archived along with the page above them are left to that page. */
export async function listArchivedPages({ db, workspace }: WorkspaceContext, boardId: string): Promise<ArchivedPage[]> {
  const found = await db
    .select({ id: pages.id, parentId: pages.parentId, title: pages.title, archivedAt: pages.archivedAt })
    .from(pages)
    .where(and(eq(pages.workspaceId, workspace.id), eq(pages.boardId, boardId), isNotNull(pages.archivedAt)))
    .orderBy(desc(pages.archivedAt), asc(pages.title));
  const times = new Map(found.map(({ id, archivedAt }) => [id, archivedAt!.getTime()]));
  return found
    .filter(({ parentId, archivedAt }) => !parentId || times.get(parentId) !== archivedAt!.getTime())
    .map(({ id, title, archivedAt }) => ({ id, title, archivedAt: archivedAt! }));
}

export async function loadPage({ db, workspace, role }: WorkspaceContext, boardId: string, pageId: string): Promise<PageDetail | null> {
  if (!z.uuid().safeParse(pageId).success) return null;
  const [found] = await db
    .select({
      id: pages.id,
      parentId: pages.parentId,
      title: pages.title,
      kind: pages.kind,
      shared: pages.sharedWithGuests,
      body: pages.body,
      version: pages.version,
      archivedAt: pages.archivedAt,
      updatedAt: pages.updatedAt,
      updatedBy: users.name,
    })
    .from(pages)
    .leftJoin(users, eq(users.id, pages.updatedBy))
    .where(and(eq(pages.workspaceId, workspace.id), eq(pages.boardId, boardId), eq(pages.id, pageId)));
  if (!found) return null;
  const { archivedAt, updatedBy, ...page } = found;
  if (role !== "guest") return { ...page, archived: archivedAt !== null, updatedBy: updatedBy || null };
  // A guest is not told that there is a page above, unless they can read that one too.
  const [above] = page.parentId ? await db.select({ id: pages.id }).from(pages).where(and(eq(pages.workspaceId, workspace.id), eq(pages.id, page.parentId))) : [];
  return { ...page, parentId: above?.id ?? null, archived: archivedAt !== null, updatedBy: null };
}

const thisPage = ({ workspace }: WorkspaceContext, pageId: string) => and(eq(pages.workspaceId, workspace.id), eq(pages.id, pageId));

/** Access can end while waiting for a turn. The database then changes nothing, which must not pass for success. */
async function update(ctx: WorkspaceContext, ids: string[], values: PgUpdateSetSource<typeof pages>): Promise<void> {
  const changed = await ctx.db
    .update(pages)
    .set(values)
    .where(and(eq(pages.workspaceId, ctx.workspace.id), inArray(pages.id, ids)))
    .returning({ id: pages.id });
  if (changed.length !== ids.length) throw new UserError("You can no longer change this page.");
}

/** Notes who last changed what a page holds. Throws if they no longer may, which undoes the change. */
export const touchPage = (ctx: WorkspaceContext, pageId: string): Promise<void> => update(ctx, [pageId], { updatedBy: ctx.userId, updatedAt: new Date() });

/** Checks that the person may edit the board's pages, then makes them wait their turn on that board. */
async function enterBoard(ctx: WorkspaceContext, boardId: string): Promise<void> {
  const role = ctx.role === "guest" ? null : await boardRole(ctx, boardId);
  if (!role) throw new UserError("That board no longer exists, or you can no longer open it.");
  if (role === "viewer") throw new UserError("Viewers can read pages but not change them.");
  await takeTurns(ctx.db, boardId);
}

async function enterPage(ctx: WorkspaceContext, pageId: string) {
  // Checked first, so that a guest is not told that a shared page is theirs to change.
  const role = await effectiveRole(ctx, sql`app.page_role(${pageId})`);
  if (!role) throw new UserError(GONE);
  if (role === "viewer") throw new UserError("You can read this page but not change it.");
  const [found] = await ctx.db.select({ boardId: pages.boardId }).from(pages).where(thisPage(ctx, pageId));
  if (!found) throw new UserError(GONE);
  await takeTurns(ctx.db, found.boardId);
  // Read again, as it may have changed while waiting.
  const [page] = await ctx.db
    .select({ id: pages.id, boardId: pages.boardId, parentId: pages.parentId, kind: pages.kind, version: pages.version, archivedAt: pages.archivedAt })
    .from(pages)
    .where(thisPage(ctx, pageId));
  if (!page) throw new UserError(GONE);
  return { ...page, role };
}

export async function enterCurrentPage(ctx: WorkspaceContext, pageId: string) {
  const page = await enterPage(ctx, pageId);
  if (page.archivedAt) throw new UserError("This page is archived. Restore it before changing it.");
  return page;
}

/** The position after the last current page under a parent, or where `aboveId` and `belowId` say. */
async function place(ctx: WorkspaceContext, boardId: string, parentId: string | null, movedId: string | null, neighbours = { aboveId: null, belowId: null } as { aboveId: string | null; belowId: string | null }): Promise<string> {
  const siblings = await ctx.db
    .select({ id: pages.id, position: pages.position })
    .from(pages)
    .where(
      and(
        eq(pages.workspaceId, ctx.workspace.id),
        eq(pages.boardId, boardId),
        parentId ? eq(pages.parentId, parentId) : isNull(pages.parentId),
        isNull(pages.archivedAt),
      ),
    )
    .orderBy(asc(pages.position), asc(pages.id));
  return positionFor(siblings, movedId, neighbours);
}

function checkParent(all: PageSummary[], parentId: string | null, height: number): void {
  if (!parentId) return;
  if (!all.some(({ id }) => id === parentId)) throw new UserError("The page above it no longer exists.");
  if (depthOf(all, parentId) + height > MAX_DEPTH) throw new UserError(`Pages can be nested up to ${MAX_DEPTH} levels deep.`);
}

export async function createPage(ctx: WorkspaceContext, input: z.output<typeof newPageInput>): Promise<{ id: string }> {
  if (input.kind === "table" && input.body.trim()) throw new UserError(NO_TEXT);
  await enterBoard(ctx, input.boardId);
  const all = await listPages(ctx, input.boardId);
  if (all.length >= MAX_PAGES) throw new UserError(`A board can hold ${MAX_PAGES.toLocaleString("en-GB")} pages. Archive some first.`);
  checkParent(all, input.parentId, 1);
  const [created] = await ctx.db
    .insert(pages)
    .values({
      ...input,
      workspaceId: ctx.workspace.id,
      position: await place(ctx, input.boardId, input.parentId, null),
      createdBy: ctx.userId,
      updatedBy: ctx.userId,
    })
    .returning({ id: pages.id });
  // A table without a column would have nowhere to type.
  if (input.kind === "table")
    await ctx.db.insert(pageColumns).values({ workspaceId: ctx.workspace.id, pageId: created!.id, name: "Name", type: "text", position: generateKeyBetween(null, null) });
  return created!;
}

/** Saves the text, or returns false if someone else changed it since `version`. */
export async function savePage(ctx: WorkspaceContext, input: z.output<typeof savePageInput>): Promise<boolean> {
  const page = await enterCurrentPage(ctx, input.pageId);
  if (page.kind === "table") throw new UserError(NO_TEXT);
  if (page.version !== input.version) return false;
  await update(ctx, [page.id], { title: input.title, body: input.body, version: page.version + 1, updatedBy: ctx.userId, updatedAt: new Date() });
  return true;
}

export async function renamePage(ctx: WorkspaceContext, input: z.output<typeof renamePageInput>): Promise<void> {
  const page = await enterCurrentPage(ctx, input.pageId);
  await update(ctx, [page.id], { title: input.title, version: page.version + 1, updatedBy: ctx.userId, updatedAt: new Date() });
}

export async function sharePage(ctx: WorkspaceContext, input: z.output<typeof sharePageInput>): Promise<void> {
  await enterCurrentPage(ctx, input.pageId);
  await update(ctx, [input.pageId], { sharedWithGuests: input.shared });
}

export async function movePage(ctx: WorkspaceContext, input: z.output<typeof movePageInput>): Promise<void> {
  const page = await enterCurrentPage(ctx, input.pageId);
  const all = await listPages(ctx, page.boardId);
  if (input.parentId && subtreeOf(all, page.id).includes(input.parentId)) throw new UserError("A page cannot go inside itself.");
  checkParent(all, input.parentId, heightOf(all, page.id));
  await update(ctx, [page.id], { parentId: input.parentId, position: await place(ctx, page.boardId, input.parentId, page.id, input) });
}

/** Archives a page and everything under it. */
export async function archivePage(ctx: WorkspaceContext, { pageId }: z.output<typeof pageInput>): Promise<void> {
  const page = await enterPage(ctx, pageId);
  if (page.archivedAt) return;
  const ids = subtreeOf(await listPages(ctx, page.boardId), pageId);
  await update(ctx, ids, { archivedAt: sql`now()` });
}

/** Brings back a page and what was archived along with it, under the same page if that is still there. */
export async function restorePage(ctx: WorkspaceContext, { pageId }: z.output<typeof pageInput>): Promise<void> {
  const page = await enterPage(ctx, pageId);
  if (!page.archivedAt) return;
  const current = await listPages(ctx, page.boardId);
  // Compared in the database, which keeps more digits than a JavaScript date.
  const together = await ctx.db
    .select({ id: pages.id, parentId: pages.parentId, title: pages.title, kind: pages.kind, shared: pages.sharedWithGuests })
    .from(pages)
    .where(
      and(
        eq(pages.workspaceId, ctx.workspace.id),
        eq(pages.boardId, page.boardId),
        sql`${pages.archivedAt} = (select p.archived_at from public.pages p where p.workspace_id = ${ctx.workspace.id} and p.id = ${pageId})`,
      ),
    );
  const ids = subtreeOf(together, pageId);
  if (current.length + ids.length > MAX_PAGES) throw new UserError("This board has no room for more pages. Archive some first.");
  const fits =
    page.parentId !== null &&
    current.some(({ id }) => id === page.parentId) &&
    depthOf(current, page.parentId) + heightOf(together, pageId) <= MAX_DEPTH;
  const parentId = fits ? page.parentId : null;
  const position = await place(ctx, page.boardId, parentId, pageId);
  await update(ctx, ids, { archivedAt: null });
  await update(ctx, [pageId], { parentId, position });
}

/** Deletes an archived page for good, with everything under it. */
export async function deletePage(ctx: WorkspaceContext, { pageId }: z.output<typeof pageInput>): Promise<void> {
  const page = await enterPage(ctx, pageId);
  if (page.role !== "admin") throw new UserError("Only board admins can delete pages for good.");
  if (!page.archivedAt) throw new UserError("Archive this page before deleting it.");
  const deleted = await ctx.db.delete(pages).where(thisPage(ctx, pageId)).returning({ id: pages.id });
  if (!deleted.length) throw new UserError("You can no longer delete this page.");
}
