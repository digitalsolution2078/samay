# SAMAY — Deployment Guide

Nothing in this repository deploys, purchases infrastructure, activates payment credentials or publishes apps. Each step below requires explicit authorization from the product owner.

## Environments
| Env | Purpose | Data | Payments |
|---|---|---|---|
| development | local | seed/demo data (`pnpm db:seed`, refuses to run in production) | none |
| staging | pre-release QA, sandbox gateways | synthetic only | Khalti/eSewa **sandbox** keys |
| production | customers | real | live merchant keys |

## Components
1. **PostgreSQL 16** (managed recommended: daily snapshots + PITR).
2. **API** (`apps/api`, Docker image, stateless, horizontally scalable).
3. **Worker** (`node dist/worker.js`, same image) — jobs, webhooks, subscription sweep, location redaction. Run ≥1.
4. **Web** (`apps/web`, Next.js) — Vercel or a Node container.
5. **Object storage** (S3-compatible) — required before enabling selfie/document features.
6. **Email + SMS providers**, **Expo push** (or FCM/APNs) — required for production messaging.

## First-time database setup
```bash
# 1. as a superuser, once per cluster (choose strong passwords from your secret manager)
psql -v owner_password=... -v app_password=... -v platform_password=... -f apps/api/scripts/create-roles.sql
createdb -O samay_owner samay
# 2. migrations (as samay_owner), on every release before the new API starts
DATABASE_URL_OWNER=postgres://samay_owner:...@host/samay node dist/db/migrate.js
```
Migrations are forward-only SQL files applied in order inside transactions under an advisory lock (safe with concurrent deploys). Write new migrations to be backward compatible with the previous API version (expand → migrate → contract).

## Environment variables
See `apps/api/.env.example`. Production refuses to start with the dev `TOKEN_PEPPER` or dev DB credentials. Never commit real values.

## Build & run
```bash
docker build -f apps/api/Dockerfile -t samay-api .
docker run --env-file prod.env -p 4000:4000 samay-api                 # API
docker run --env-file prod.env samay-api node dist/worker.js           # worker
docker run --env-file prod.env samay-api node dist/db/migrate.js       # migrations
```

## CI/CD
`.github/workflows/ci.yml`: install → typecheck → core tests → API integration tests against PostgreSQL 16 → dependency audit (advisory). Recommended release flow: merge to `main` → build image tagged with commit SHA → migrate staging → deploy staging → smoke tests → manual approval → migrate + deploy production.

## Monitoring
- Health: `GET /health` (checks DB).
- Errors: ship structured logs (pino JSON) to your log platform; add Sentry or equivalent (⏳ not wired).
- Uptime: external probe on `/health` and the web root.
- Platform metrics: `GET /v1/platform/metrics` (dead jobs, failed webhooks, failed payments, offline sync volume).

## Backups & restore
- Managed PITR (7–30 days) + nightly logical dump (`pg_dump -Fc`) to separate storage.
- Quarterly restore drill into a scratch instance; run `pnpm --filter @samay/api test` against it is NOT appropriate (it drops the schema) — instead run read-only smoke queries.

## Rollback
1. Re-deploy the previous image tag (API + worker + web).
2. Migrations are not auto-reverted. Because migrations are written expand-first, the previous API version keeps working on the newer schema. If a migration must be undone, ship a new forward migration.

## Scaling notes (design targets, not proven capacity)
- Check-in path: one row lock per employee + a handful of indexed queries. Load-test `POST /v1/attendance/events` at expected morning peaks (e.g. 100k employees within 30 min ≈ 55 req/s average, plan for 10× bursts) before claiming capacity.
- Move rate-limit state to Redis when running multiple API instances.
- Reports compute daily facts on the fly; for organizations above ~2,000 employees add a materialised `attendance_days` table maintained by the worker.
- Partition `attendance_events` by month when it exceeds ~100M rows.

## Mobile release
See `apps/mobile/README.md`: development builds via EAS, internal testing track (Google Play) and TestFlight before any public release; store privacy/data-safety answers must match `docs/SECURITY_PRIVACY.md` (location: collected, not shared, used for app functionality, not in background).
