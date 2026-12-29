# Deploy Plank to Vercel

This puts one Plank instance online with Vercel, Neon and email delivery. File storage is optional. Replace `plank.example.com` with
your own address and `you@example.com` with your own email throughout. Run commands from the repository folder.

## Start on the free tiers

For a **personal, non-commercial project**, you can start at **$0/month** if you have email delivery
and stay within the free allowances. Running an open-source app for paid client work still counts as
commercial use under [Vercel's fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines).
For that use, choose Pro or [run Plank on your own server](../README.md#docker).

Follow the numbered steps below with these choices:

1. Use Vercel Hobby and Neon Free. To avoid buying a domain, run just the CLI commands from step 6 first.
   Copy its stable production address from **Domains** (for example, `https://my-plank.vercel.app`)
   into `APP_URL` in step 1. Use that address throughout. When you reach step 6, configure the
   region and environment variables without linking again or adding a custom domain.
2. Skip step 3. **Remove the local storage defaults** from `app.env` by leaving `S3_ENDPOINT`,
   `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` empty. Leave the AI settings empty too.
3. In step 4, use an existing SMTP account that permits transactional email, or Resend Free if you
   control a sending domain. The Vercel address works for the app, but you cannot verify it as your
   own email domain. Skip Google sign-in if you only need email codes.
4. In step 8, test the features you enabled. Check that a second person can receive an invitation
   and sign in before inviting the whole team. Keep backups and check usage in each provider's dashboard.
   GitHub integration is optional. For manual releases, run migrations first, then `vercel deploy --prod`.

### What can change the bill?

| Service | Used for | Plan to start with |
|---|---|---|
| [Vercel](https://vercel.com/pricing) | The app and daily maintenance | Hobby is free for personal, non-commercial use. Pro starts at $20/month plus additional usage. Plank users do not need Vercel accounts. |
| [Neon](https://neon.com/docs/introduction/plans) | PostgreSQL 17 or 18 | Free includes 1 GB of storage per project, 100 compute unit hours and 5 GB of public transfer per project per month. Restore history covers up to 6 hours or 1 GB of changes, whichever comes first. |
| [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/) | Attached files (optional) | Skip this to start. Storage, operations and backups can add costs. |
| [Resend](https://resend.com/docs/knowledge-base/resend-sending-limits) | Sign-in codes, invitations and optional notifications | Free includes 100 emails per day and 3,000 per month. Domain registration is separate. |
| Google Cloud | "Continue with Google" (optional) | Free |

Vercel, Neon and Resend limits checked on 2026-12-28. Free plans can interrupt service at their limits.
If Neon runs out of compute or public transfer, the database can become unavailable until the next
billing period or an upgrade. Take backups before reaching those limits.

**What about Supabase?** [Supabase Free](https://supabase.com/pricing) includes a 500 MB Postgres
database per project. It would replace the database service only. These steps use Neon. Before
using Supabase, test the migration and all three restricted logins in an empty project. Never use
the database owner for the running app.

Someone who signs in by email needs a code, so reaching the email limit locks those people out until it resets.
Google sign-in keeps working.

## 1. Prepare the settings files

Keep production settings outside the repository. A file named `.env.production.local` inside it would be picked up by
local builds and could point the tests at real data.

```sh
mkdir -p ~/.config/plank && chmod 700 ~/.config/plank
grep -v '^MIGRATION_DATABASE_URL=' .env.example > ~/.config/plank/app.env
grep '^MIGRATION_DATABASE_URL=' .env.example > ~/.config/plank/owner.env
chmod 600 ~/.config/plank/*.env
```

`app.env` goes to Vercel. `owner.env` holds the database owner's address, which can bypass every access rule. It
stays on your machine.

Generate five different secrets by running this five times:

```sh
openssl rand -base64 36 | tr '+/' '-_'
```

Use three as the database passwords in step 2, one as `AUTH_SECRET` and one as `CRON_SECRET`. Set
`APP_URL=https://plank.example.com`, with no slash at the end. Save everything in your password manager too.

## 2. Database: Neon

1. Create a project. Choose **PostgreSQL 17 or 18**, which Plank is tested on, and the region nearest your team, such
   as AWS Singapore. Neither can be changed later.
2. Copy the owner's connection string with connection pooling **off** into `owner.env` as `MIGRATION_DATABASE_URL`.
3. In `app.env`, write the other three addresses. Use the same host with `-pooler` added to its first part, the same
   database name, and a generated password for each:

   ```sh
   DATABASE_URL=postgres://plank_app:PASSWORD_1@ep-example-123456-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
   AUTH_DATABASE_URL=postgres://plank_auth:PASSWORD_2@ep-example-123456-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
   WORKER_DATABASE_URL=postgres://plank_worker:PASSWORD_3@ep-example-123456-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
   ```

Do not create the `plank_` roles in Neon's console. Roles made there can bypass row-level security, and Plank refuses
to start with them. Step 7 creates them correctly.

## 3. File storage: Cloudflare R2 (optional)

Skip this step if you disabled attachments.

1. Create a bucket named `plank-files`. Leave public access off.
2. Under the bucket's **Settings**, add this CORS policy on the JSON tab:

   ```json
   [{ "AllowedOrigins": ["https://plank.example.com"], "AllowedMethods": ["PUT"], "AllowedHeaders": ["content-type", "if-none-match"], "MaxAgeSeconds": 3600 }]
   ```
3. From the R2 overview, manage API tokens and create one with **Object Read & Write**, limited to `plank-files`.
4. Fill in `app.env`. A bucket created in a jurisdiction such as the EU has its own endpoint, shown in its settings.

   ```sh
   S3_ENDPOINT=https://ACCOUNT_ID.r2.cloudflarestorage.com
   S3_BUCKET=plank-files
   S3_ACCESS_KEY_ID=from the token
   S3_SECRET_ACCESS_KEY=from the token
   S3_REGION=auto
   ```

5. Check the bucket. Every line must say `ok`, above all "an uploaded file cannot be replaced". If any fails, leave the
   four `S3_` settings empty, which turns attachments off, until it is fixed.

   ```sh
   pnpm exec tsx --conditions=react-server --env-file="$HOME/.config/plank/app.env" scripts/check-storage.ts
   ```

   It reads the whole file, so run it after steps 2 and 4 are filled in as well.

## 4. Email: SMTP or Resend

**Existing SMTP account:** Replace the local `SMTP_URL` with the connection URL from your provider,
set `MAIL_FROM` to an approved sender and remove `RESEND_API_KEY`. Continue to step 5.

**Resend:**

1. Add a sending domain, such as `mail.example.com`, and create the DNS records Resend shows. Wait until it says
   verified.
2. Create an API key with sending access only, limited to that domain.
3. Fill in `app.env`, and remove the `SMTP_URL` line. Plank takes one or the other.

   ```sh
   RESEND_API_KEY=re_...
   MAIL_FROM="Plank <plank@mail.example.com>"
   ```

## 5. Google sign-in (optional)

1. In Google Cloud, create a project and set up its consent screen with the audience **External**. Leave it in
   **Testing**: Plank asks only for name, email address and picture, so people need not be on the test list and see no
   warning. **In production** also asks for a home page and a privacy policy.
2. Create an OAuth client of type **Web application** with this redirect URI:
   `https://plank.example.com/api/auth/callback/google`
3. Put its ID and secret in `app.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. To skip Google, leave both empty.

Google sign-in does not open Plank to everyone. People still need an invitation.

## 6. Vercel project

Install the current Vercel CLI, then link the folder to a new project named `plank`:

```sh
pnpm add -g vercel@latest
vercel login
vercel link
```

In the project's settings on vercel.com:

1. **Functions:** set the region nearest the database. Singapore is `sin1`.
2. **Domains:** add `plank.example.com` and create the DNS record Vercel shows.
3. **Environment Variables:** paste the contents of `app.env`. Select **Production only** and mark them as secret.
   Check that `MIGRATION_DATABASE_URL` is not in the list.

To offer the chat that drafts tasks, also set `AI_PROVIDER`, `AI_API_KEY` and `AI_MODEL`. Set a spending limit with the
provider too. Chat stays off until you set limits in Plank, under **AI usage and limits** in the account menu.

Do not connect a Git repository yet, and decline if `vercel link` offers to. The first release needs its database
tables before it goes live, so it is deployed by command. Step 10 connects GitHub afterwards.

## 7. Create the tables and go live

The migration creates the three restricted roles, then the tables. The second command lets you sign in and create
workspaces. Both read the production files explicitly, so they cannot fall back to your local database.

```sh
pnpm exec tsx --env-file="$HOME/.config/plank/app.env" --env-file="$HOME/.config/plank/owner.env" scripts/migrate.ts
pnpm exec tsx --env-file="$HOME/.config/plank/owner.env" scripts/bootstrap.ts --email you@example.com
vercel deploy --prod
```

If Neon rejects a password as insecure, generate another, update `app.env` and Vercel, and run the migration again.

## 8. Check it before inviting anyone

1. `curl -fsS https://plank.example.com/api/health` answers `{"status":"ok"}`.
2. Sign in with an emailed code. If you enabled Google, sign out and sign back in with Google.
3. Create a workspace for your own team, which you will keep, because Plank cannot delete workspaces yet.
   Add a board and a task. If you enabled attachments, attach a small text file, download it, then delete it.
4. Invite another address of your own to the workspace as a viewer.
   Check that the invitation arrives, and that this person sees only that workspace and cannot edit anything.
5. Remove that person again.
6. Run maintenance once. It must answer with counts and `"failed":0`:

   ```sh
   curl -fsS -X POST -H "Authorization: Bearer $(grep '^CRON_SECRET=' ~/.config/plank/app.env | cut -d= -f2-)" https://plank.example.com/api/maintenance
   ```
7. In Vercel, open **Schedules** and check that `maintenance` is listed and active.

## 9. Rehearse a restore

Do this once before the first client joins, and again after big changes. It restores a copy into a temporary
local database and compares it with the original.

```sh
OWNER_URL=$(grep '^MIGRATION_DATABASE_URL=' ~/.config/plank/owner.env | cut -d= -f2-)
docker run -d --rm --name plank-restore -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18-alpine
until docker exec plank-restore pg_isready -q -h 127.0.0.1; do sleep 1; done
docker exec plank-restore psql -U postgres -c "create role plank_app" -c "create role plank_auth" -c "create role plank_worker"

(umask 077; docker exec plank-restore pg_dump --format=custom --no-owner "$OWNER_URL" > ~/.config/plank/plank.dump)
docker exec -i plank-restore pg_restore -U postgres --no-owner --dbname=postgres < ~/.config/plank/plank.dump

COUNTS="select (select count(*) from workspaces), (select count(*) from tasks), (select count(*) from comments), (select count(*) from pg_policies)"
docker exec plank-restore psql "$OWNER_URL" -Atc "$COUNTS"
docker exec plank-restore psql -U postgres -Atc "$COUNTS"
```

Both lines of counts must match. An error that names a role only Neon has, such as `neondb_owner`, does not matter.
Any other error does. The tools must be at least as new as the server, so raise `18` if Neon runs a newer version.
Then delete the copy, which holds client data:

```sh
docker stop plank-restore
rm ~/.config/plank/plank.dump
```

For a mistake within Neon's history window, restoring the project to an earlier time in Neon's console is quicker.
Neither method covers attached files, which exist only in R2.

## 10. Connect GitHub

From here on, merging to `main` puts the new version live. Connect the repository in the project's **Settings → Git**
on vercel.com, or from the repository folder:

```sh
vercel git connect
```

Then check three things:

1. **Settings → Git:** the production branch is `main`.
2. **Settings → Environment Variables:** every setting from `app.env` is ticked for **Production** only. Previews run
   code that nobody has reviewed yet, so they must never reach production data.
3. **On GitHub, Settings → Rules → Rulesets:** `main` requires a pull request and the `verify` check to pass. Vercel
   does not wait for GitHub's checks, so without this rule a broken change can be merged and go live.

Vercel also builds a preview of every other branch you push. With no settings of its own, a preview shows only that the
app builds: its pages do not work. To use one, give **Preview** its own values for everything in `app.env`, with a
separate Neon branch that holds no client data, and set `APP_URL` to the exact address you open.

## 11. Later releases

Merging releases the app but never touches the database. First see whether the release has a migration:

```sh
git fetch origin
git diff --stat origin/main...origin/BRANCH -- drizzle
```

**Nothing listed:** merge the pull request once its checks pass. The new version is live a minute or two later.

**Files listed:** migrate before merging. The live version keeps running on the new tables until the merge is deployed,
so a migration may add things but must not remove or rename anything that version uses. Do that in a later release.

1. Take a backup as in step 9.
2. Check out the pull request's branch and migrate from it:

   ```sh
   git switch BRANCH && git pull && pnpm install --frozen-lockfile
   pnpm exec tsx --env-file="$HOME/.config/plank/app.env" --env-file="$HOME/.config/plank/owner.env" scripts/migrate.ts
   ```

3. When it says `Database is up to date.`, merge the pull request.

After either kind, check that `curl -fsS https://plank.example.com/api/health` answers `{"status":"ok"}` and open a board.

**If a release goes wrong,** `vercel rollback` returns to the previous version of the app. It does not undo a migration.
It also stops merges from going live, so once a fix is merged, promote its deployment to turn that back on:

```sh
vercel promote DEPLOYMENT_URL
```

**To change a setting,** update `app.env` and Vercel, then redeploy the current production deployment from the
**Deployments** page. A running deployment keeps its old settings. Changing `AUTH_SECRET` signs everyone out.
