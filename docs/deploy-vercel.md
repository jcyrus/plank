# Deploy Plank to Vercel

This puts one Plank instance online with Vercel, Neon, Cloudflare R2 and Resend. Replace `plank.example.com` with
your own address and `you@example.com` with your own email throughout. Run commands from the repository folder.

| Service | Used for | Plan to start with |
|---|---|---|
| Vercel | The app and its daily maintenance | Pro, $20 a month. The free Hobby plan is only for personal or non-commercial use. |
| Neon | PostgreSQL 17 or 18 | Free keeps 6 hours of history for undoing mistakes. Launch keeps up to 7 days and is billed by use, so choose it before real client work. |
| Cloudflare R2 | Attached files | Free up to 10 GB |
| Resend | Sign-in codes and invitations, plus notifications for people who turn them on | Free up to 100 emails a day and 3,000 a month |
| Google Cloud | "Continue with Google" (optional) | Free |

Prices and limits were checked on 2026-12-26.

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

## 3. File storage: Cloudflare R2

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

## 4. Email: Resend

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
2. Sign in with an emailed code. Sign out, then sign in with Google.
3. Create a workspace for your own team, which you will keep, because Plank cannot delete workspaces yet. Add a board,
   attach a small text file to a task, download it, then delete it.
4. Create a second workspace for your first client. Invite another address of your own to the first one as a viewer.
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
