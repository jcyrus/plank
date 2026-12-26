# Plank

Private Kanban boards for client work. One instance, one isolated workspace per client, no per-seat fees.

Plank is in development. Workspaces, members, roles, boards, tasks, comments, file attachments,
search, notifications, and Plane and Jira imports work today. [PLAN.md](PLAN.md) has the full scope.

## Run it locally

You need Node.js 22.12 or later, [pnpm](https://pnpm.io) and a Docker-compatible runtime such as OrbStack.

```sh
pnpm install
cp .env.example .env.local
docker compose up -d --wait
pnpm db:migrate
pnpm plank:bootstrap --email you@example.com
pnpm dev
```

Open http://localhost:3000 and sign in with that address. Local email arrives at http://localhost:8026.

## Roles

| | Admin | Member | Viewer |
|---|:-:|:-:|:-:|
| Read the workspace | ✓ | ✓ | ✓ |
| Create, edit, move and archive tasks; comment; attach files | ✓ | ✓ | |
| Manage boards, columns and labels; delete tasks | ✓ | | |
| Manage people, invitations and settings | ✓ | | |

**Operators**, added with `pnpm plank:bootstrap`, can also create workspaces. They cannot see workspaces they
do not belong to.

## Deploy

You need PostgreSQL 17 and an SMTP provider. [.env.example](.env.example) documents every variable.

- `DATABASE_URL` must use the role `plank_app`, `AUTH_DATABASE_URL` the role `plank_auth` and
  `WORKER_DATABASE_URL` the role `plank_worker`. Choose a long password for each, using URL-safe characters.
  The migration creates all three roles.
- `MIGRATION_DATABASE_URL` is the database owner. Give it only to the migration and bootstrap commands,
  never to the running app. Migrations set the role passwords in SQL, so keep `log_statement` at its default
  of `none` if you run your own server.
- For Google sign-in, authorise the redirect URI `{APP_URL}/api/auth/callback/google`.

Run `pnpm db:migrate` before each new version goes live.

### File attachments

Attachments need a **private** S3-compatible bucket, such as Cloudflare R2. Set the four `S3_` variables, with
credentials that can read, write and delete objects in that bucket only. Leave them empty to turn attachments off.

Browsers upload straight to the bucket, so it needs a CORS rule. On R2, with your own `APP_URL`:

```json
[{ "AllowedOrigins": ["https://plank.example.com"], "AllowedMethods": ["PUT"], "AllowedHeaders": ["content-type", "if-none-match"], "MaxAgeSeconds": 3600 }]
```

### Daily maintenance

`POST /api/maintenance` clears abandoned uploads and retries unsent email and file deletions. Set `CRON_SECRET`
to turn it on. Vercel then calls it daily, as [vercel.json](vercel.json) describes. Elsewhere, call it from cron:

```sh
curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://plank.example.com/api/maintenance
```

### Vercel and Neon

1. Create a Neon project with PostgreSQL 17.
2. Use the owner's direct connection string as `MIGRATION_DATABASE_URL` on your own machine.
3. Write the other three URLs with the pooled host (`-pooler`) and the role names above.
4. Run `pnpm db:migrate`, then `pnpm plank:bootstrap --email you@example.com`.
5. Set every variable except `MIGRATION_DATABASE_URL` in Vercel and deploy.

Create the three `plank_` roles through the migration, not the Neon console. Console roles can bypass
row-level security, and Plank refuses to start with them.

Point preview deployments at a separate Neon branch, never at production data, and set `APP_URL` to the address
you open them at: sign-in is refused from any other origin.

### Docker

```sh
docker build --target tools -t plank-tools .
docker build --target app -t plank .

docker run --rm --env-file migrate.env plank-tools
docker run --rm --env-file migrate.env plank-tools pnpm plank:bootstrap --email you@example.com
docker run -d --env-file app.env -p 127.0.0.1:3000:3000 plank
```

`migrate.env` holds the four database URLs. `app.env` holds everything except `MIGRATION_DATABASE_URL`.
Docker does not strip quotes in these files, so write values without them.

Put a TLS-terminating proxy in front. It must overwrite `X-Forwarded-For` with the client's address, or set
`CLIENT_IP_HEADER` to a header it does overwrite; otherwise clients can dodge per-address rate limits.

### Back up and restore

```sh
pg_dump --format=custom --no-owner --file=plank.dump "$MIGRATION_DATABASE_URL"
```

To restore, run `pnpm db:migrate` against a new, empty database so the roles exist, then:

```sh
pg_restore --clean --if-exists --no-owner --dbname="$MIGRATION_DATABASE_URL" plank.dump
```

The dump does not contain attached files. Back up the bucket separately.

## Moving from Plane

An admin opens **New board**, then **Import a project**, and chooses a JSON file. The preview matches Plane's
people to workspace members and its states to columns. An import can be undone.

Plane's own JSON export leaves out descriptions. To keep them, make the file with this command instead. It reads
from Plane and changes nothing there. Create the API key in your Plane profile settings.

```sh
PLANE_API_KEY=... pnpm plank:export-plane --project https://plane.example.com/team/projects/<id> --out ~/plane.json
```

The file holds everything in the project, so delete it once imported. Uploaded files and images are not copied.

## Moving from Jira

Import the same way, choosing a CSV file. In Jira, search for the project's issues, order them by key, then export
with **Export CSV (all fields)**. Your Jira language must be English. Jira limits how many issues one file can hold,
so export a larger project in parts and import each part to the same board.

Descriptions and comments are converted from Jira's formatting. Jira's file has no email addresses, so people are
matched by full name. Times are read in your browser's time zone, because Jira writes them in yours. Attached files,
time entries and links between tasks are not copied; the preview lists everything left out.

## How isolation works

Every product query runs in a transaction that sets the current user and workspace, as a database role
subject to row-level security. Policies check membership in the database, so a missing filter in application
code returns nothing instead of another client's data. `tests/integration/rls.test.ts` proves this, and fails
if a new workspace table arrives without a policy.

## Test

```sh
pnpm typecheck && pnpm lint && pnpm test
pnpm exec playwright install chromium
pnpm build && pnpm test:e2e
```

## License

[AGPL-3.0-only](LICENSE)
