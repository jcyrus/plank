# Plank

Private Kanban boards for client work. One instance, one isolated workspace per client, no per-seat fees.

Plank is in development. Workspaces, members, roles, boards, tasks and comments work today.
File attachments, search, notifications and Jira and Plane imports come next. [PLAN.md](PLAN.md) has the full scope.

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
| Create, edit, move and archive tasks; comment | ✓ | ✓ | |
| Manage boards, columns and labels; delete tasks | ✓ | | |
| Manage people, invitations and settings | ✓ | | |

**Operators**, added with `pnpm plank:bootstrap`, can also create workspaces. They cannot see workspaces they
do not belong to.

## Deploy

You need PostgreSQL 17 and an SMTP provider. [.env.example](.env.example) documents every variable.

- `DATABASE_URL` must use the role `plank_app`, and `AUTH_DATABASE_URL` the role `plank_auth`. Choose a long
  password for each, using URL-safe characters. The migration creates both roles.
- `MIGRATION_DATABASE_URL` is the database owner. Give it only to the migration and bootstrap commands,
  never to the running app. Migrations set both role passwords in SQL, so keep `log_statement` at its default
  of `none` if you run your own server.
- For Google sign-in, authorise the redirect URI `{APP_URL}/api/auth/callback/google`.

Run `pnpm db:migrate` before each new version goes live.

### Vercel and Neon

1. Create a Neon project with PostgreSQL 17.
2. Use the owner's direct connection string as `MIGRATION_DATABASE_URL` on your own machine.
3. Write the other two URLs with the pooled host (`-pooler`) and the role names above.
4. Run `pnpm db:migrate`, then `pnpm plank:bootstrap --email you@example.com`.
5. Set every variable except `MIGRATION_DATABASE_URL` in Vercel and deploy.

Create `plank_app` and `plank_auth` through the migration, not the Neon console. Console roles can bypass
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

`migrate.env` holds the three database URLs. `app.env` holds everything except `MIGRATION_DATABASE_URL`.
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
