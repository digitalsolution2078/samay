# SAMAY — Development Plan

Status of each item is tracked in `PROGRESS.md`. A phase is "done" only when the Definition of Done (below) holds for every item in it.

## Phase 1 — Foundation
1. Monorepo, TypeScript, test runner, CI.
2. `@samay/core`: BS/AD calendar (validated data + tests), NPT time utilities, Nepali numerals, i18n catalogs (en/ne), permission catalog, design tokens.
3. Database schema + migrations with RLS on every tenant table; app role without BYPASSRLS.
4. Auth: email/password (scrypt), sessions (hashed opaque tokens, revocation), email verification, password reset, phone OTP (+977 default) via provider interface, Google/Apple ID-token verification.
5. Onboarding: preferences (language, calendar, time format), create org, join via invitation link / org code (approval) / QR / admin-created account.
6. RBAC: system roles + custom roles + branch/team scopes.
7. Employee management: CRUD, statuses, types, working modes, CSV import with validation preview + duplicate detection, export.

## Phase 2 — Core attendance MVP
1. Attendance state machine and event model (append-only, idempotent).
2. Geofence with GPS-uncertainty logic; multiple locations per branch.
3. Dynamic signed QR with replay prevention; static QR with extra factor.
4. Web attendance (browser geolocation, clearly labelled as lower-accuracy).
5. Breaks, multiple sessions per day, overnight shifts.
6. Offline sync endpoint (batch, idempotent, clock-skew estimation, review routing).
7. Risk signals: mock location flag, clock skew, impossible travel, replay, repeated coordinates, stale fix, unregistered device.
8. Mobile app: home, check-in/out, QR scan, offline queue, attendance history.

## Phase 3 — Organization management
Branches, departments, teams, shifts (fixed/flexible/rotating/night/split), policy versions, leave types/balances/requests/approvals (multi-level), holidays (weekly off, org/branch/province, review-before-publish import), regularization workflow, admin dashboard, reports (daily/monthly, BS/AD periods), CSV/XLSX/PDF export.

## Phase 4 — Commercial SaaS
Plans/entitlements in DB, employee-limit enforcement (no data deletion), subscription lifecycle (trial, grace, renewal, downgrade), Khalti/eSewa/Fonepay providers with server-side verification, invoices, enterprise inquiry, super admin portal, landing page, notifications (in-app, push, email) with quiet hours and dedupe.

## Phase 5 — Advanced
ID cards (PNG/PDF + public verification + revocation), attendance certificates, biometric gateway (push API + LAN connector spec), selfie verification, optional face verification (consent-gated), API keys + scoped permissions, signed webhooks with retries, SOS.

## Phase 6 — Production readiness
Security review, load tests on check-in endpoints, physical device testing, privacy review, store listings, deployment runbooks.

## Definition of Done (per feature)
Frontend + backend + DB integrated; authz and tenant isolation tested; input validation; error states; tests passing; responsive; EN + NE strings; correct calendar behaviour; docs updated. Planned ≠ implemented.

## Decisions needing the product owner
| Decision | Why it can't be assumed |
|---|---|
| Official brand palette + logo files | Brand site unreachable from build env; tokens are provisional. |
| SMS gateway (Sparrow SMS / Aakash SMS / other) + credentials | Paid, needs merchant account. |
| Khalti / eSewa / Fonepay merchant credentials | Payment accounts. |
| Email provider (Resend / SES / SMTP) | Credentials + sending domain. |
| Google / Apple OAuth client IDs | Developer accounts. |
| Hosting (region, provider) | Cost commitment. |
| VAT registration / invoice format (PAN/VAT) | Legal entity specifics. |
| Holiday dataset source of truth for each year | Must be verified against the official gazette before publishing. |
| BS 2084+ calendar data | Must be confirmed against the officially published Panchanga. |
