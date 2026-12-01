# SAMAY — Security & Privacy

Status legend: ✅ implemented and tested · 🟡 implemented, not yet tested end-to-end · ⏳ planned.

## 1. Tenant isolation (defence in depth)
| Layer | Mechanism | Status |
|---|---|---|
| Database | `FORCE ROW LEVEL SECURITY` on every tenant table; request role `samay_app` has no `BYPASSRLS`; policies key on `app.org_id` set per transaction (`SET LOCAL` via `set_config(..., true)`) | ✅ `test/isolation.test.ts` (hand-written SQL cannot read/insert/update another org) |
| Cross-org views | Org-switcher policies (own memberships/roles/orgs) apply **only when no org is active**, so in-org queries never see another tenant | ✅ |
| Composite FKs | `(org_id, id)` foreign keys: a row cannot reference another org's branch/employee/shift | ✅ |
| API | Every org route resolves membership from `X-Org-Id` + session, checks permission, then applies manager scope (branches/teams/self) | ✅ |
| Privileged role | `samay_platform` used only in narrow, named code paths (token lookups, super-admin routes); platform actions are audited with justification | ✅ |
| Super admin | **No endpoint** returns an organization's employee records, attendance, locations or files to platform staff | ✅ by design |

## 2. Authentication & sessions
- Passwords: scrypt (N=2¹⁵, r=8, p=1), NFKC-normalised; timing-equalised for unknown users. ✅
- Sessions: 256-bit random opaque tokens, stored as HMAC-SHA256 with a server pepper; revocable; listed per device. ✅
- Lockout: 5 failed logins → 15 min lock; per-route rate limits on all auth endpoints. ✅
- OTP: 6 digits, 10-min expiry, 5 attempts, max 3 codes / 10 min per number, stored hashed, never logged. ✅
- Google / Apple: ID tokens verified against provider JWKS with audience = our client IDs; account linking only when **both** emails are verified. 🟡 (needs client IDs)
- Password reset revokes all sessions; email enumeration avoided. ✅
- Web: BFF pattern — bearer token kept in an httpOnly cookie on the web server; browser never sees it; CSRF header check on mutations. (see `apps/web`)
- MFA (TOTP): ⏳ planned (schema-ready; not implemented).

## 3. Attendance integrity
- Server timestamps for online events; offline events skew-corrected and bounded (`offlineMaxAgeHours`), older → rejected to the correction workflow. ✅
- Append-only events (DB trigger blocks UPDATE of original fields and all DELETEs). Corrections create adjustment events with approval history. ✅
- Idempotency: `(org, employee, client_event_id)` unique; per-employee row lock serialises concurrent taps. ✅
- Geofence decisions account for GPS uncertainty; ambiguous fixes go to review, never silent acceptance. ✅
- Dynamic QR: HMAC-signed, 30 s windows, nonce reuse blocked per employee, cross-org tokens rejected, secret rotation. ✅
- Risk signals (mock location, clock skew, impossible travel, repeated coordinates, stale fix, unregistered device, offline delay) raise a score; **no single signal labels a person fraudulent** — high scores route to human review. ✅

## 4. Location privacy
- Captured only at attendance events (and SOS when the user explicitly opts in for that alert). No background tracking exists in any client; Android blocks the background-location permission.
- Precise coordinates visible only with `attendance.location.read`; branch/team managers without it see geofence result only. ✅
- Retention: coordinates redacted after the policy's `locationRetentionDays` (default 90) by the worker; SOS coordinates after 30 days. ✅
- IP address is never presented as location; it is used only for optional office-network checks.

## 5. Data protection
- TLS everywhere (terminate at the load balancer; HSTS via Helmet).
- Secrets only from environment / secret manager; `.env*` ignored by git; logger redacts auth headers.
- CSV exports neutralise spreadsheet formula injection. ✅
- Webhooks: HMAC-SHA256 signature over `timestamp.body`, 5-minute replay window guidance, HTTPS-only and private-IP rejection in production, retries with backoff. ✅
- API keys: prefix + peppered hash, read-only scopes, expiry, revocation, last-used tracking. ✅
- File storage (selfies, documents): ⏳ not enabled until S3-compatible storage is configured; selfie methods are refused rather than faked.
- Encryption at rest: rely on managed PostgreSQL / disk encryption; application-level field encryption for emergency contacts ⏳.

## 6. Data inventory (what SAMAY stores)
| Data | Purpose | Who can see | Retention |
|---|---|---|---|
| Name, employee code, designation, branch, department | Employment administration | Org admins/HR, scoped managers, the employee | Life of org account |
| Phone / email | Login, notifications | Admins with `employees.read`; never on public pages | Life of account |
| Emergency contact | Safety | `employees.sensitive.read` + the employee | Life of account |
| Attendance events (time, method, verification) | Attendance records / payroll input | Scoped managers, the employee | Org-defined (default indefinite) |
| Precise coordinates + accuracy | Geofence verification & disputes | `attendance.location.read` + the employee | Default 90 days, then redacted |
| Device id, app version, IP | Fraud prevention, support | Admins via event detail | With the event |
| Audit logs | Accountability | Org: own org; platform: super admin | ⏳ define (recommend 2 years) |

Citizenship documents or other sensitive identifiers are **not required** for any feature.

## 7. Account & organization deletion
- User deletion (`DELETE /v1/me`): anonymises the user, revokes sessions, unlinks employee profiles (employment records remain with the employer). Owners must transfer ownership first. ✅
- Organization export: employee CSV + attendance CSV/JSON ✅; full machine-readable export ⏳.
- Organization deletion workflow (grace period, export, hard delete): ⏳ requires a business policy decision.

## 8. Operational security checklist (pre-production)
- [ ] Dependency audit in CI blocking on high severity (currently advisory).
- [ ] External penetration test (OWASP ASVS L2), focus: access control, tenant isolation, file access.
- [ ] Rate limiting backed by a shared store (Redis) when running >1 API instance (in-memory today).
- [ ] WAF / DDoS protection at the edge.
- [ ] Backup restore drill (see DEPLOYMENT.md).
- [ ] Legal review of the privacy policy, terms and DPA drafts in `docs/legal/` against Nepal's Individual Privacy Act 2075 and target-market laws.
