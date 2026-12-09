# Deploying and operating ICU Manager

Production runs on one small DigitalOcean droplet (1 GB RAM). Nothing is built
on the droplet: code is built on a workstation and copied over.

- Web app and API: `https://<SITE_HOST>` (currently `138-68-67-206.sslip.io`)
- Stack directory on the droplet: `/root/anesth`
- Containers: `icu_caddy_prod` (HTTPS, the only public one), `icu_server_prod`
  (API), `icu_client_prod` (web files), `icu_postgres_prod` (database)

## Everyday deploys

Run from the repository root on the workstation:

| Command | What it does |
| --- | --- |
| `sh scripts/deploy.sh web` | Builds the web app and copies it. Live immediately. |
| `sh scripts/deploy.sh server` | Compiles the API, copies it, restarts it and waits until it is up. |
| `sh scripts/deploy.sh backup server migrate` | Use when the database schema changed: backup first, new code, then the migration. |
| `sh scripts/deploy.sh stack` | Applies `docker-compose.yml` and `Caddyfile`. |
| `sh scripts/deploy.sh status` | Containers, memory, last API log lines. |

Steps can be combined in one call; they run in the order given.

The phone app is separate: build the APK (see below) and hand it to staff.

## Settings on the droplet

`/root/anesth/.env` (readable by root only):

| Name | Purpose |
| --- | --- |
| `JWT_SECRET` | Signs sessions. At least 32 random characters (`openssl rand -hex 32`). Changing it signs everyone out. |
| `SITE_HOST` | Hostname Caddy gets the certificate for. |
| `CORS_ORIGINS` | `https://<SITE_HOST>` |
| `LAB_USER`, `LAB_PASSWORD` | Lab portal login used by the lab import. |
| `GEMINI_API_KEY` | Reading values from uploaded lab reports and monitor photos. |
| `GEMINI_MODELS` | Optional. Comma-separated models tried in order (default `gemini-flash-latest,gemini-2.5-flash,gemini-2.5-pro`). Change it if Google retires one. |
| `CLINIC_TIME_ZONE` | Optional. Time zone for dose schedules and overdue alerts (default `Asia/Baghdad`). |
| `FIREBASE_SERVICE_ACCOUNT_B64` | Push notifications to the phone app. |
| `REQUIRE_PASSWORD_CHANGE_BEFORE` | Optional ISO date. Every account whose password is older must choose a new one at the next sign-in. |

After editing `.env`: `cd /root/anesth && docker compose up -d --no-build`.

If the droplet gets a new IP address: update `SITE_HOST` and `CORS_ORIGINS`,
run the command above (Caddy obtains a new certificate), and rebuild the phone
app with the new host in `ICUMobile/src/api/config.ts`. The web app needs no
rebuild. A DigitalOcean Reserved IP or a real domain avoids all of this.

## Database changes

The schema is in `server/prisma/schema.prisma`; each change is a folder in
`server/prisma/migrations`. To add one:

1. Edit `schema.prisma`.
2. Write the migration SQL:
   `npx prisma migrate diff --from-schema-datamodel <previous schema file> --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/<timestamp>_<name>/migration.sql`
3. Apply and test locally: `npx prisma migrate deploy && npx prisma generate`.
4. Production: `sh scripts/deploy.sh backup server migrate`.

Only add things (columns, tables). Anything that changes or removes existing
data needs a tested plan and a backup you have checked.

## Backups

- Every night at 00:15 UTC the droplet writes
  `/root/backups/nightly/icu_db-YYYY-MM-DD.sql.gz` (14 days kept, plus one per
  month for a year). Log: `/var/log/icu-backup.log`.
- These files are on the same disk as the database. **Turn on DigitalOcean
  Backups for the droplet** (or copy the files elsewhere) to survive losing the
  droplet. Uploaded files (lab reports, photos) live in the Docker volume
  `anesth_uploads_data` and are only covered by a droplet-level backup.

Restore the database from a nightly file (this replaces the current data):

```sh
cd /root/anesth
docker compose stop server
gunzip -c /root/backups/nightly/icu_db-YYYY-MM-DD.sql.gz > /tmp/restore.sql
docker exec -i icu_postgres_prod psql -U postgres -c 'DROP DATABASE icu_db;' -c 'CREATE DATABASE icu_db;'
docker exec -i icu_postgres_prod psql -U postgres -d icu_db < /tmp/restore.sql
rm /tmp/restore.sql
docker compose up -d --no-build
```

## If something goes wrong after a deploy

- API not starting: `docker logs --tail 50 icu_server_prod`. The previous
  compiled code is not kept on the droplet; check out the last good commit on
  the workstation and run `sh scripts/deploy.sh server` again.
- Web app broken: check out the last good commit and `sh scripts/deploy.sh web`.
- The droplet stops answering (web, API and SSH all time out): it has run out
  of memory. Power-cycle it from the DigitalOcean panel; the containers start
  again by themselves.

## Shared clinical logic

Dose schedules, overdue doses, fluid balance, ventilation maths, GCS / SOFA /
APACHE II, allergy matching and value limits live once, in `shared/src`.
`node scripts/sync-shared.mjs` copies them into the server, web and phone
projects (the build scripts do this automatically). Edit `shared/src` only,
then run the tests: `cd client && npx vitest run`.

## Phone app

```sh
cd ICUMobile/android
export JAVA_HOME=/opt/homebrew/opt/openjdk@17 ANDROID_SDK_ROOT=$HOME/Library/Android/sdk
./gradlew assembleRelease
# → app/build/outputs/apk/release/app-release.apk
```

Raise `versionCode` / `versionName` in `android/app/build.gradle` for every
build that goes to staff.

## Never commit

Patient files and server state are ignored by git on purpose
(`server/uploads/`, `server/lab_session_data/`, database dumps, `.env` files).
The repository is public: check `git status` before every commit.
