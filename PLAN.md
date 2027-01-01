# Plank: implementation plan

**Status:** approved on 2026-12-26. Slices 1 to 7 are done and
approved; Slice 8 awaits approval. Next is deployment, described in [docs/deploy-vercel.md](docs/deploy-vercel.md).
**Date:** 2026-12-26

Plank is a lean, open-source Kanban app that replaces Plane and Jira for agency clients: private
per-client workspaces, no per-seat fees, minimal operations.

## 1. Decisions

| Area | Decision |
|---|---|
| Tenancy | One multi-tenant instance, one workspace per client |
| Isolation | `workspace_id` and Postgres RLS on every tenant-scoped table |
| Auth | Email code and Google, invite-only, no public signup |
| Data | Drizzle on Postgres 17 or 18: Neon in production, OrbStack locally |
| App | Next.js App Router, strict TypeScript, Tailwind, shadcn/ui, `pnpm` |
| Hosting | Vercel subdomain for our instance; Dockerfile for everyone else |
| URLs | Path-based (`/w/acme/b/WEB`), with the origin set by `APP_URL`; no domain in code |
| License | AGPL-3.0-only, public repo |
| Look | Dense, quiet, keyboard-first, light and dark |
| Importers | Jira CSV and Plane JSON, both in Slice 3 |

### Defaults to confirm

Approving this plan approves these choices, which the interview did not settle:

1. **Workspace branding is a name and accent colour.** No logo upload in v1.
2. **Viewers are read-only and cannot comment.** Clients who need to comment are `member`s.
3. **Only instance operators create workspaces.** Operators get no automatic access to workspaces they
   do not belong to. (One exception since Slice 5: AI usage totals, with the names of workspaces and people.)
4. **A task can have several assignees.** (Changed from one, because many tasks in Plane have several.)
5. **Imports bring over text, not files.** Web links on a task are kept. Uploaded files and images are
   left out, because their Plane addresses need a Plane login. (Changed from keeping
   attachment URLs as links.)
6. **Email uses Resend's API or any SMTP server**, so self-hosters can use any provider. (Changed from SMTP only.)
7. **Notifications are not emailed by default.** Each person can turn that on for themselves in the inbox.

### Out of scope

Sprints/cycles, story points, Gantt charts, time tracking, custom workflow engines, subtasks,
activity history, live multi-user sync, public boards and billing. Boards refresh on window focus.

## 2. Architecture

### Database roles

| Role | Used by | Access |
|---|---|---|
| `plank_owner` | Migrations only | Owns tables; never in the web app's environment |
| `plank_app` | All product requests | Non-owner, `NOBYPASSRLS`, limited by RLS |
| `plank_auth` | Auth library only | Auth tables only |
| `plank_worker` | Notification email, file deletion, maintenance endpoint | No tables; six functions that claim and finish queued work |

### Request context

All product queries go through one helper, `withWorkspace(userId, workspaceId, fn)`. It opens a
transaction and calls `set_config('app.user_id', ..., true)` and `set_config('app.workspace_id', ..., true)`.
The settings are transaction-local, so they cannot leak through a pooled connection. With no context
set, policies match nothing. Lint rules block importing the raw database client elsewhere.

`userId` always comes from the verified session. `workspaceId` is resolved from the URL slug and is
never trusted alone: policies look up the user's membership.

Outside assistants use `withAssistant` instead. `userId` then comes from a signed access token, and the same
transaction also requires a live row in `assistant_grants` and the workspace's switch.

### Policy rules

- Tenant policies require the active workspace **and** a sufficient role, for reads (`USING`) and writes
  (`WITH CHECK`).
- Role lookup uses a small `SECURITY DEFINER` function with a fixed `search_path`, owned by `plank_owner`.
  This avoids recursive policies on `memberships`.
- RLS is **enabled, not forced**, because forcing it would also subject that owner-owned function to RLS.
  The safeguard is that the app never connects as owner; startup fails if its role owns tables, is a
  superuser or has `BYPASSRLS`.
- **Tenant references use composite foreign keys**, such as `(workspace_id, column_id)`. Postgres foreign
  key checks bypass RLS, so a plain `column_id` key could point into another client's workspace.
- Server code also checks roles to give clear errors. RLS remains the security boundary.

### Roles

| Action | admin | member | viewer |
|---|:-:|:-:|:-:|
| Read boards, tasks, comments, attachments | ✓ | ✓ | ✓ |
| Create, edit, move and archive tasks; comment; attach files | ✓ | ✓ | |
| Edit or delete own comments | ✓ | ✓ | |
| Delete tasks and any comment | ✓ | | |
| Manage boards, columns and labels | ✓ | | |
| Manage members, invitations, settings and imports | ✓ | | |

### Data model

| Slice | Tables |
|---|---|
| 1, global | `users`, `sessions`, `accounts`, `verifications`, `rate_limits`, `instance_operators` |
| 1, tenant | `workspaces` (its `id` is the tenant key), `memberships`, `invitations` |
| 2, tenant | `boards`, `columns`, `tasks`, `labels`, `task_labels`, `task_assignees`, `comments` |
| 3, tenant | `attachments`, `storage_deletions`, `notifications`, `imports` |
| 4, global | `jwks` and seven `oauth_` tables, for the sign-in library only |
| 4, tenant | `assistant_grants` |
| 5, global | `ai_settings` |
| 5, tenant | `ai_usage` |
| 6, tenant | `pages` |
| 7, tenant | `page_columns`, `page_rows` |

- `users` has RLS too: `plank_app` sees only the current user and people in the active workspace.
- `tasks` holds title, Markdown description, column, `position`, priority
  (`none`/`low`/`medium`/`high`/`urgent`), due date (`date`, no timezone), number and `archived_at`.
- Tasks have readable keys such as `WEB-42`, from the board key and a per-board counter.
- `position` is `text COLLATE "C"`. Fractional keys need byte ordering; a language collation can
  sort them incorrectly.

## 3. Slice 1: tenancy, auth and RBAC

**Outcome:** invited people can sign in, switch workspaces and manage members, with isolation proven by tests.

**Check first**
- Current Drizzle syntax for roles, policies and enabling RLS. Anything it cannot express, including
  grants and functions, goes in reviewed SQL migrations.
- On Neon, roles created by SQL lack `BYPASSRLS`, and transaction-local settings work through its pooler.
- The auth library, planned as Better Auth, can run on `plank_auth` with invite-only signup hooks.

**Build**
1. Git repo, Next.js scaffold, license, lint, typecheck, test setup, CI, and `compose.yaml` with Postgres
   and Mailpit.
2. Roles, schema, grants, policies and `withWorkspace`.
3. Email-code and Google sign-in:
   - Codes are single-use, short-lived and rate-limited in Postgres.
   - Unknown emails get the same response as known ones.
   - Google sign-in requires a verified email.
   - New accounts need a pending invitation.
4. `pnpm plank:bootstrap --email <address>` to create the first operator.
5. Workspace creation, switcher and settings.
6. Invitations: hashed, expiring, single-use tokens bound to the invited email.
7. Member list, role changes and removal. The database prevents removing or demoting the last admin.
8. App shell, design tokens, light and dark themes, Dockerfile and self-hosting README.

**Required RLS integration tests**, run on real Postgres as `plank_app`:
- A user in workspace A cannot select, insert, update or delete workspace B's rows, even with known IDs.
- Setting `app.workspace_id` to B without membership returns nothing.
- Rows cannot be moved to B by changing `workspace_id`.
- Missing context returns zero rows; context does not survive on a reused connection.
- Someone who is admin in A and viewer in B cannot write in B.
- Viewers and members cannot change roles, including their own.
- Removing a member ends access on their next request.
- **Catalog guard:** the suite fails if any table with `workspace_id` lacks RLS or a policy, or if a tenant
  foreign key omits `workspace_id`. Slices 2 and 3 inherit this automatically.

## 4. Slice 2: boards and tasks

**Outcome:** a client team can run its daily work in Plank.

**Build**
1. Tables, policies and composite keys for boards, columns, tasks, labels and comments.
2. Board and column create, rename, reorder and delete. Deleting a non-empty column requires choosing
   where its tasks go.
3. Drag-and-drop for cards and columns with dnd-kit, including keyboard and screen-reader support.
4. Optimistic moves:
   - The client sends the moved item and its neighbours' IDs; the server computes the position.
   - A move updates one row.
   - Moves on one board take turns on a database lock, so simultaneous moves cannot pick the same spot.
     A unique index backs this up. (Changed from retrying during Slice 2: retries still failed under load.)
   - Failed moves roll back visibly with an error message.
5. Task slide-over at a shareable URL: title, Markdown description, assignees, priority, due date, labels
   and comments.
6. Conflict check on descriptions: a stale save is rejected and the user's text is kept.
7. List/board toggle, sharing filters for assignee, label, priority and due date.
8. Keyboard shortcuts for creating, opening, moving and closing tasks.

Rendered Markdown is sanitized and raw HTML is disabled.

**Tests**
- Cross-workspace and role checks for every new table.
- References to another workspace's column, label or assignee are rejected.
- Ordering: start, middle, end, empty column, repeated inserts and concurrent moves.
- A move changes exactly one row.
- Markdown script and unsafe-link injection.
- Browser test: create, drag, reload, edit, comment; then a forced failure and rollback.

## 5. Slice 3: files, search, notifications and import

**Outcome:** an existing Jira or Plane project can move into Plank.

Both parsers were checked against real exports on a private machine. The samples in this repository are made up.

### Attachments
- Private R2 bucket through the S3 API, so self-hosters can use compatible storage.
- The server checks access, records a pending attachment and returns a short-lived upload URL. After
  upload it verifies the object's size before marking it ready.
- Downloads use URLs valid for 60 seconds and are served as attachments, so uploaded HTML cannot run in the app.
- Default limit is 50 MB per file, configurable. Object keys are server-generated and start with the workspace ID.
- Deletions are queued and retried, so failures do not leave files behind silently.

### Quick search
- `Cmd+K` / `Ctrl+K` finds tasks by key or title, plus boards and common actions, in the active workspace.
- Plain Postgres matching; no separate search service. (Changed from a trigram index: Postgres will not use one
  under row-level security. Matching 10,000 tasks directly took about 9 ms.)

### Notifications
- For people who turned it on, notification email goes out at once. Failed email is retried for 7 days unless the notification is read first.
- In-app inbox for assignments and mentions, visible only to the recipient.
- Mentions store user IDs, and only workspace members can be mentioned.
- No notification for your own actions.
- Email is sent after the change commits. Failures never block the change and are retried.

### Importers
Both were checked against real exports. What they showed:
- Plane's own JSON export has no descriptions, so `pnpm plank:export-plane` reads them through Plane's API.
- Many tasks have several assignees. Everyone matched to a member is assigned; anyone left unmatched is named in
  the description.

Both formats convert to one validated `ImportBundle`, then share the same preview and write path.

1. An admin selects a file. It is parsed in the browser, avoiding the host's request-size limit.
2. The preview shows counts, status-to-column mapping, user mapping and everything that will be dropped.
   Sensible defaults are prefilled, so a clean file takes one click.
3. The server validates and writes in batches, with progress.
4. Source IDs are unique per board, so retrying an interrupted import does not create duplicates.
5. An import can be undone. The confirmation warns that later edits to its tasks are lost.

| Source data | Result in Plank |
|---|---|
| Status or state | Column |
| Title, description, priority, due date, labels | Matching fields, with descriptions converted to Markdown |
| Assignees | Suggested by email or full name, then confirmed or changed in the preview |
| Comments, if in the export | Comments with the original author name and date, marked as imported and not editable |
| Task key | Number kept when the board has the same key |
| Epic, type, module | Labels, if chosen in the preview |
| Sprint, cycle, estimate, parent, custom fields | Dropped and reported in the preview |

Jira's CSV repeats column headers, writes dates in each site's own format and holds wiki markup, which is converted to
Markdown. It names people without their email. Its times have no zone and are read in the browser's.
The limit is 10,000 tasks per import.

### Maintenance
One authenticated daily endpoint retries file deletions and unsent email, and clears abandoned uploads.
Vercel schedules it for our instance; self-hosters call it from cron.

**Tests**
- Users cannot get upload or download URLs for another workspace's files.
- Expired URLs, wrong sizes and abandoned uploads are handled.
- Search and notifications never cross workspaces or recipients.
- Both importers: fixtures, malformed files, repeat imports, interrupted imports and undo.

### Slice 4: outside assistants

People connect their own Claude, ChatGPT or Gemini to `/api/mcp`, by signing in through OAuth 2.1.

- **Scoped reads and writes.** Edits, moves, comments and append-only memory require extra workspace approval and OAuth scopes. All tools reuse the existing services, so board roles and restricted boards apply unchanged.
- **Off by default.** A workspace admin allows assistants, then each person chooses workspaces when connecting.
- **Signed access tokens last 15 minutes and cannot be taken back,** so every request checks `assistant_grants`.
  Disconnecting, leaving the workspace, or an admin turning assistants off ends access at once.
- **Assistants introduce themselves,** by a published document or dynamic registration. That gives no access. Names are
  self-declared, so the approval page also shows where the person will be sent back to. Registrations nobody approves
  within a day are deleted.
- **Email addresses are never returned.** Text in tasks is marked as information, not instructions.
- **Limits:** 60 requests a minute per connection and workspace, of which 20 may write.

**Tests**
- An assistant cannot reach a workspace that was not chosen, was switched off, or that the person left.
- A token that has not expired stops working after disconnecting.
- Viewers and people without access to a restricted board cannot create tasks.
- A wrong label, column or person creates nothing.

### Slice 5: chat that drafts tasks

A chat card on the board turns a description into draft tasks, using the operator's API key.

- **The model cannot write.** Its two tools look up task titles and suggest drafts. People add drafts themselves, through the
  same checks as any new task, so hostile text in a task can at most produce a bad suggestion.
- **Three switches:** the server's AI settings, an operator's limits, and the workspace admin. All are off at first.
- **The database enforces the limits.** `reserve_ai_tokens` holds an upper estimate before a request, one request at a time,
  and `settle_ai_tokens` replaces it with what was used. If a server stops part-way, the hold stays.
- **Months are in UTC.** A person's limit covers all their workspaces.
- **Only counts are kept,** in `ai_usage`, per person, day and model or assistant. Never prompts, answers or task text.
  Chats lived in the browser tab until Slice 8, which saves them for their author.
- **Operators see names and totals** through functions that check `is_operator()`. They gain no access to a workspace, and
  workspace admins cannot see what their colleagues use.
- **Outside assistants are counted too,** as requests and created tasks. Their tokens are on the person's own plan.

**Tests**
- Requests sent at once cannot pass a limit. A stopped, failed or abandoned chat is settled.
- Only this workspace's names and titles are sent, and no email addresses.
- Viewers, outsiders, people without access to a restricted board, and other websites are refused before anything is sent.
- Nobody but an operator can read the report or change the limits.

### Slice 6: board pages and the knowledgebase

A board has a bar of pages: **Tasks**, at the address it always had, and **Knowledgebase**.

- **Pages hold Markdown** and use the description editor. They cannot hold images yet, as attachments belong to tasks.
- **Guests are the risk.** On their board they hold the role `member`, which is right for tasks. Every policy on `pages` also
  asks for `active_role()`, which guests lack, and lets them read only current pages with `shared_with_guests` set.
- **Sharing covers one page.** A shared page inside an internal one is listed at the top for guests, without naming the other.
- **Title and text share a version,** so a stale save is refused and shown beside the newer one.
- **Changes to the tree take turns on the board's lock,** so two moves cannot make a loop. Pages nest up to five levels.
- **Archived together, restored together:** pages archived in one go share the exact time. Only board admins delete, and
  only from the archive.

**Tests**
- Other workspaces, and people without access to a restricted board, find no pages, by list, address or search.
- Guests read shared pages only and write nothing, even in SQL as `plank_app`.
- Loops, a sixth level and a parent on another board are refused.

### Slice 7: typed tables

A page can be a table instead of text. It keeps its place in the tree, its sharing and its archive.

- **Cells are `jsonb`, by column ID.** Saving one writes that key alone, so edits to other cells of the row are kept.
- **Types are checked in the service.** A column keeps its type, and links open `http`, `https` and `mailto` addresses only.
- **Policies ask `app.table_pages` once per query.** Asking `app.page_role` for each row took 619 ms for a full table, and
  this takes 6. Guests follow the same rule as for pages.
- **Guests see names of people they know on the board.** Anyone else in a person cell is "Someone", without an ID.
- **Removing a column or choice empties its cells in the same transaction,** and cell edits wait for it.
- **Limits:** 30 columns, 1,000 rows and 2 MB of cells, since a table is sent whole. The browser sorts and filters, and draws
  200 rows at a time.

**Tests**
- Other workspaces, viewers and guests change nothing, even in SQL as `plank_app`, and read only what its page allows.
- Simultaneous edits to one row all survive. Values of the wrong type are refused.
- Keyboard use, sorting, filtering and a guest's view work in the browser.

### Slice 8: the Chat page and saved chats

A board's third page, **Chat**, answers questions. The card on the board drafts tasks as before. Both use one service.

- **Chats are saved, which reverses Slice 5.** Policies on `chats` and `chat_messages` show them to their author only, while
  that person can open the board. A foreign key to `memberships` deletes them when the person leaves the workspace.
- **The browser sends one message, not the conversation.** The server reads the rest from the database, so nobody can put
  words in the assistant's mouth.
- **A question and its answer have numbers next to each other,** so two windows cannot mix them up. An answer that was
  stopped or failed is marked, and only such an answer can be replaced. The browser names each question, so sending it
  again never saves it twice.
- **`chat_reads_content` is a switch of its own, off at first.** Without it the chat knows what it did before. With it there
  are three more tools, `get_task`, `search_pages` and `read_page`. They only read, on this board, as the person who asks.
- **Turning that off also covers the past.** Answers and drafts made while it was on are marked, and left out of what is sent.
- **All reading for one answer shares 10,000 tokens,** which the reservation includes.
- **The model still cannot write.** A draft becomes a task through the person, once: adding it locks the chat.
- **Answers are not trusted.** HTML shows as text, images are not loaded and links show their full address, since a page
  could ask the model to leak what it read. The list of what was read comes from the server.
- **Viewers can ask,** without the tools for drafts and board memory. Guests have no chat.

**Tests**
- A colleague, a workspace admin and an operator find nothing of someone's chats, even in SQL as `plank_app`.
- With the switch off, no description, comment, page, assignee or due date reaches the model. Email addresses never do.
- A draft added three times at once becomes one task.
- In the browser: ask about a page, open what was read, reload, go on, rename and delete.

Next, if wanted: images in pages.

## 6. Completion gate for every slice

1. `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:e2e` and `pnpm build` all pass.
2. Work is in small conventional commits, each independently revertible. Applied migrations are never
   edited; corrections use new migrations.
3. A **fresh subagent** reviews the slice diff against this plan and the security/RLS boundaries.
4. Real findings are fixed and the checks rerun.
5. The result is presented with test output, review findings and any deviations. Work stops there until
   the maintainer approves the next slice.

## 7. Operations

- **Configuration:** validated at startup and documented in `.env.example`. Google sign-in, file storage
  and AI chat are optional and hidden when unset. A way to send email is required.
- **Migrations:** run as an explicit release step with the owner credential, before the new version goes live.
- **Previews:** use a separate Neon branch with seed data, never production data.
- **Backups:** Neon point-in-time restore for our instance; `pg_dump` and restore steps for self-hosters.
  A restore is rehearsed before the first client is onboarded.
- **Logs:** exclude task content, email addresses, login codes and signed URLs.
