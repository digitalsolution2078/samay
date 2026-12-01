# SAMAY — A Hajiri App · समय — हाजिरी एप

Attendance and employee-management SaaS built Nepal-first: Bikram Sambat calendar, Nepal Standard Time (UTC+05:45), +977 phone login, NPR billing, English and नेपाली.

A product by **Digital Solution Pvt. Ltd.** · digitalsolutionnepal.com

## Repository
| Path | What |
|---|---|
| `packages/core` | Shared domain engine (TypeScript, no runtime deps): BS/AD calendar, time, geofence with GPS uncertainty, attendance state machine & daily evaluation, signed QR, risk signals, leave & report math, EN/NE i18n, permissions, plans, design tokens |
| `apps/api` | Fastify + PostgreSQL 16 API (`/v1`), row-level-security tenant isolation, worker, migrations, OpenAPI |
| `apps/web` | Next.js web: landing page, organization admin, employee self-service, super admin |
| `apps/mobile` | Expo (React Native) employee app for Android & iOS with offline queue |
| `docs/` | API guide, security & privacy, deployment, manuals, payments & cost estimate, biometric gateway, legal drafts |
| `ARCHITECTURE.md` · `DEVELOPMENT_PLAN.md` · `PROGRESS.md` | Design, roadmap, honest status |

## Quick start (local)
```bash
pnpm install
# PostgreSQL 16 running locally; creates roles + samay_dev/samay_test (uses `su postgres -c psql`; set PSQL to override)
apps/api/scripts/dev-db.sh
pnpm db:migrate && pnpm db:seed          # dev demo data (refuses to run in production)
pnpm dev:api                             # http://localhost:4000, OpenAPI UI at /docs
pnpm dev:web                             # http://localhost:3000
```
Dev logins after seeding: `owner@demo.samay.local`, `sita@demo.samay.local`, platform admin `admin@samay.local` — password `samay-dev-password` (override with `SEED_PASSWORD`).

## Tests
```bash
pnpm --filter @samay/core test     # unit tests incl. day-by-day BS/AD cross-validation
pnpm --filter @samay/api test      # integration tests against real PostgreSQL (drops & recreates samay_test)
pnpm -r typecheck
```

## Key design decisions
- **Integrity first:** append-only attendance events, server timestamps, idempotent offline sync, policy versioning, corrections as separate approved adjustments.
- **Isolation twice:** PostgreSQL RLS (forced, non-bypass role) *and* API authorization with manager scoping.
- **Privacy by design:** location only at attendance events, no background tracking, coordinates redacted after retention, platform staff cannot browse employee data.
- **Honest calendar:** BS data cross-validated for 2000–2083; later years flagged *provisional* until the official calendar is published via the platform admin.

## Brand note
The Digital Solution brand palette could not be retrieved from the build environment. Colors in `packages/core/src/design/tokens.ts` are **provisional placeholders** — replace them with the official palette (single file).
