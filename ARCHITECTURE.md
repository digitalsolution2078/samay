# SAMAY — Architecture

SAMAY — A Hajiri App (समय — हाजिरी एप) is a multi-tenant attendance and employee-management SaaS by Digital Solution Pvt. Ltd.

## 1. Repository audit (Dec 2026)

The repository started empty: no prior code, assets, or configuration. Nothing was rebuilt; everything here is new.
The official brand site (digitalsolutionnepal.com) could not be reached from the build environment, so the design tokens in `packages/core/src/design/tokens.ts` are **provisional** and marked as such. Replace them with the official palette before release (one file to change).

## 2. Technology decisions

| Layer | Choice | Why |
|---|---|---|
| Monorepo | pnpm workspaces | Shared domain code across API, web and mobile without publishing packages. |
| Domain engine | `packages/core` — pure TypeScript, zero runtime deps | Calendar, time, geofence, attendance state machine, QR tokens, risk, leave and report math run identically on server, web and mobile (offline). Fully unit-tested. |
| Backend | Fastify 5 + `pg` + plain SQL migrations | Small, fast, mature; schema-validated routes; OpenAPI generation. Plain SQL keeps RLS policies, constraints and indexes explicit and reviewable. |
| Database | PostgreSQL 16 | Relational integrity, row-level security for tenant isolation, JSONB for policy snapshots, partial indexes. |
| Tenant isolation | **Two layers**: (1) every tenant query runs in a transaction with `SET LOCAL app.org_id` under a non-superuser role with `FORCE ROW LEVEL SECURITY`; (2) API authorization checks membership + permission before any query. | Frontend filtering is never relied on. A bug in one layer is caught by the other. |
| Auth | Opaque session tokens (SHA-256 hashed at rest), scrypt passwords, OTP via pluggable SMS provider, Google/Apple ID-token verification via JWKS | Revocable sessions, no JWT secret-rotation pitfalls, no native deps. |
| Web | Next.js (App Router) | Landing page (SEO), org admin, employee self-service, super admin in one deployable. |
| Mobile | React Native + Expo (development builds) | Native location (`expo-location`), camera/QR (`expo-camera`), secure storage (`expo-secure-store`), local DB (`expo-sqlite`) for the offline queue; one codebase for Android + iOS; shares `@samay/core`. |
| Jobs | Postgres-backed job table (`jobs`) with `FOR UPDATE SKIP LOCKED` worker | No Redis needed at launch; swap to a queue service only when volume demands. |
| Storage | S3-compatible object storage (Cloudflare R2 / AWS S3 / MinIO) behind signed URLs | Cheap, standard, private-by-default. |
| Tests | Vitest; API integration tests run against a real PostgreSQL instance | Tenant-isolation and RLS tests must hit a real database. |

Flutter was considered and rejected: it would split domain logic into Dart and TypeScript, doubling the calendar/attendance engine and its test surface. Supabase/Firebase were rejected as the primary backend: attendance integrity (server timestamps, idempotent offline sync, policy versioning, risk scoring) needs server-side logic anyway, and self-hosted Postgres avoids lock-in and per-MAU pricing.

## 3. System view

```
 ┌───────────────┐   ┌───────────────┐   ┌────────────────────┐
 │ Mobile (Expo) │   │ Web (Next.js) │   │ Biometric gateway  │
 │ offline queue │   │ admin/employee│   │ (LAN connector)    │
 └──────┬────────┘   └──────┬────────┘   └─────────┬──────────┘
        │ HTTPS (Bearer session / API key / device key)│
        ▼                    ▼                       ▼
 ┌──────────────────────────────────────────────────────────┐
 │ API (Fastify)  /v1                                        │
 │  auth → tenant resolver → permission guard → handler     │
 │  @samay/core: geofence, QR verify, risk, sessions, leave │
 └──────┬──────────────────────────────┬────────────────────┘
        │ SET LOCAL app.org_id (RLS)   │ jobs (SKIP LOCKED)
        ▼                              ▼
 ┌──────────────┐               ┌───────────────────────────┐
 │ PostgreSQL   │               │ Worker: notifications,    │
 │ RLS enforced │               │ webhooks, reports, email  │
 └──────────────┘               └───────────────────────────┘
```

## 4. Multi-tenancy

- `organizations` is the tenant root. Every tenant-owned table has `org_id NOT NULL` and an RLS policy `org_id = current_setting('app.org_id')::uuid`.
- The API connects as `samay_app` (no `BYPASSRLS`). Migrations run as the owner role. Platform super-admin reads go through explicit, audited `platform` routes that use a separate code path (`withPlatform`) and write an `audit_logs` row with a justification.
- One `users` row per human; `memberships` (user × org × role) give multi-org access. The active org is chosen per request via the `X-Org-Id` header and is validated against memberships.
- Organization codes are 8+ random characters from an unambiguous alphabet, rate-limited, and **join requests via code require admin approval**. Invitation links carry a 256-bit random token, stored hashed.

## 5. Authorization

Permissions are strings (`employees.read`, `attendance.approve`, …) defined in `@samay/core/permissions`. System roles (owner, hr_admin, branch_manager, team_manager, employee) are seeded per org; orgs may create custom roles with any subset. Branch/team managers are additionally **scoped**: queries are filtered to employees in their assigned branches/teams (`membership_scopes`). Precise location data requires `attendance.location.read`.

## 6. Attendance integrity model

- `attendance_events` is **append-only** (enforced by a trigger that rejects UPDATE/DELETE except retention redaction of coordinates). Corrections live in `attendance_corrections` with their approval history and produce *adjustment* events; the original is never modified.
- Each event stores: server timestamp, device timestamp, sync timestamp, method, lat/lng/accuracy, geofence result, verification status, policy version id, device/session metadata, shift id, offline flag, risk flags + score.
- **Idempotency**: clients generate a UUID `client_event_id` per event; `(org_id, employee_id, client_event_id)` is unique, so offline retries never duplicate.
- **State machine** (`@samay/core/attendance/state`) validates the transition (e.g. no check-out without an open check-in, no double check-in) on the server against the employee's last effective event.
- **Offline events** are accepted with `verification_status = pending_review` unless policy allows auto-verification; device-clock skew is estimated from `device_sent_at` vs server receive time and the corrected time is bounded by a policy window (`offline_max_age_hours`). Events older than that window are rejected into review, never silently accepted.
- **Policy versions**: attendance policies are versioned; events reference the version they were evaluated under, so policy edits never rewrite history.

## 7. Location and geofencing

- Location captured **only** at attendance events (and an opt-in SOS event). No background tracking exists in any client.
- Server computes Haversine distance to every authorized location of the branch. Decision with uncertainty: `inside` if `distance + accuracy ≤ radius`; `outside` if `distance − accuracy > radius`; otherwise `uncertain` → client is asked to retry for a better fix, and if still uncertain the event is routed per policy (`uncertain_action: review | reject | accept`).
- Readings older than `max_location_age_s` or with accuracy worse than `max_accuracy_m` are rejected with actionable error codes.
- Precise coordinates are redacted after the org's `location_retention_days` by a scheduled job (geofence result retained).

## 8. QR attendance

Dynamic QR = `v1.<branchId>.<window>.<nonce>.<hmac>` where `window = floor(t / rotationSeconds)`, HMAC-SHA256 over the payload with a per-branch secret. The server accepts the current and previous window only, and records `(branch, nonce)` used per employee to block screenshot replay within the window. Static QR is supported but forces an additional factor (GPS) by policy.

## 9. Calendar engine

`@samay/core/calendar` converts BS↔AD using a month-length table (BS 2000–2090) vendored from `nepali-date-converter` (MIT). The table was cross-checked day-by-day against an independent implementation (`nepali-datetime`, used only as a dev/test oracle): **both agree exactly for BS 2000–2083**. They disagree for 2084–2090 (future years not yet officially published at the time of writing). Those years are flagged `provisional` and conversions return `provisional: true` so the UI can warn. Super admins can publish verified year data (`calendar_years` table) which overrides the bundled table once the official Panchanga calendar is released.

## 10. Billing

Plans and entitlements are DB rows (`plans`, `plan_features`), not code constants. Enforcement uses active-employee count. Exceeding a limit blocks *adding* employees, never deletes or hides records. Payment gateways (Khalti, eSewa, Fonepay) are behind a `PaymentProvider` interface; production keys come from env; webhooks/callbacks are verified server-side against the gateway's lookup API before a payment is marked paid.

## 11. Data model (summary)

See `apps/api/migrations/*.sql` for the authoritative schema. Key groups:

- Identity: `users`, `user_preferences`, `auth_identities`, `sessions`, `otp_challenges`, `password_resets`
- Tenancy: `organizations`, `memberships`, `roles`, `role_permissions`, `membership_scopes`, `invitations`, `join_requests`
- Structure: `branches`, `branch_locations` (geofences), `departments`, `teams`, `employees`, `employee_devices`, `employee_documents`
- Policy: `attendance_policies`, `attendance_policy_versions`, `shifts`, `shift_assignments`
- Attendance: `attendance_events`, `attendance_corrections`, `qr_nonces`
- Leave: `leave_types`, `leave_balances`, `leave_requests`, `leave_approvals`
- Calendar: `holidays`, `calendar_years`
- Commercial: `plans`, `plan_features`, `subscriptions`, `payments`, `invoices`, `enterprise_inquiries`
- Platform: `audit_logs`, `notifications`, `api_keys`, `webhook_endpoints`, `webhook_deliveries`, `jobs`, `support_tickets`, `sos_events`, `system_settings`, `feature_flags`, `id_cards`, `certificates`, `devices`, `device_sync_logs`

## 12. Payroll readiness

Attendance produces daily *facts* (worked minutes, late minutes, overtime minutes, status) per employee per day; payroll (future) will consume these facts through a read model and never mutate attendance. BS-month periods are first-class in the calendar engine.
