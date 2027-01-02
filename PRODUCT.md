# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Agencies and independent builders** managing client projects where each client gets an isolated workspace.
- **Client stakeholders and team members** collaborating on tasks with role-based permissions (Admin, Member, Viewer).
- **Operators** provisioning client workspaces on a self-hosted or single-instance deployment.

## Product Purpose

Plank provides private Kanban boards for client work: one instance, one isolated workspace per client, and zero per-seat fees. Users track tasks across customizable columns and a sortable list view, discuss changes with rich-text descriptions and mentions, attach files via direct S3 uploads, and receive inbox/email notifications.

## Positioning

Database-enforced row-level security (PostgreSQL RLS policies checked inside every transaction) guarantees strict per-client isolation without SaaS per-seat billing. Full keyboard operation, optimistic mutations with undo, and Plane/Jira migration tools keep client delivery fast and self-contained.

## Operating Context

Primary usage is desktop web (macOS/Windows/Linux browsers), extended to mobile web for quick triage. Core workflows include Kanban drag-and-drop (mouse, touch, and keyboard), inline table editing with bulk selection, task inspection in a slide-over panel, command-palette search (`⌘K`), saved filters, inbox triage, member invitations, and workspace/board administration.

## Capabilities and Constraints

- **Stack**: Next.js 16 (App Router, RSC), React 19, Tailwind CSS v4, Base UI primitives (`@base-ui/react`), `@dnd-kit`, TipTap 3, Drizzle ORM, PostgreSQL RLS, `better-auth`. Package manager: `pnpm` only.
- **Board access**: Workspace-wide by default, or restricted to explicit members and workspace admins. Board roles override inherited permissions in either direction. Board admins manage access and columns. Workspace admins retain visibility and lifecycle controls.
- **Knowledgebase**: Nested Markdown pages and typed tables per board for lasting material. Internal by default; a page can be shared with the board's guests, who read only.
- **Outside assistants**: People can connect their own Claude, ChatGPT or Gemini to read boards and create tasks. With additional approval they can edit and move cards, post comments and append board memory. Off until a workspace admin allows it; each person chooses the workspaces.
- **Chat**: A Chat page per board answers questions, and a floating card on the board drafts tasks from a description. One assistant behind both, on the operator's API key and within monthly limits. Off until an operator sets limits and a workspace admin allows it. It sees board memory, names and task titles until the admin also lets it read tasks and the knowledgebase. Nothing is added until someone reviews it. Chats are saved for their author only. Viewers can ask but not draft; guests have no chat.
- **Roles**: Admin, Member, Viewer, plus instance Operators (who can create workspaces, and see AI usage totals and set its limits).
- **Preserved E2E & Accessibility Contracts**: Native `<select>` controls (`<NativeSelect>`) for E2E `.selectOption()` compatibility; semantic `<dl><dt><dd>` task metadata; `<section aria-label={name}>` with pure `<h2>{name}</h2>`; `data-task`, `data-saving`, `data-row`, `data-cell`, `data-edit`, and `data-bulk-bar` hooks; visible `ThemeToggle` (`aria-label="Switch between light and dark"`); keyboard shortcuts (`⌘K`, `⌘\`, `C`, `A`, `[`, `]`, `Space`, `F`, `L`, `F2`, `X`, `E`, `⌘Z`, `Esc`, `?`).

## Brand Commitments

- **Name**: Plank
- **Workspace Identity**: Deterministic maritime signal-flag marks (`SignalFlag`) in six calibrated accents (`harbor`, `kelp`, `signal`, `brass`, `plum`, `slate`).
- **Voice**: Direct, plainspoken, concrete action labels. No marketing hype or filler.

## Product Principles

1. **Speed first**: Optimistic updates, instant panel opening from card fields, and keyboard-first shortcuts.
2. **Clarity over noise**: Progressive disclosure keeps columns, lists, and settings calm until interaction demands detail.
3. **Isolation by default**: Every workspace feels private, self-contained, and trustworthy.
4. **Full keyboard & touch parity**: Every drag, edit, filter, and navigation flow works without a mouse.
5. **Accessible in every mode**: Full Light and Dark support, `prefers-reduced-motion`, `prefers-reduced-transparency`, and `prefers-contrast: more`.
