# SAMAY — Progress & Known Limitations

Last updated: 2026-12-02. "Verified" means an automated test or a real run in this repository, not a claim.

## Verification summary
| Check | Result |
|---|---|
| `@samay/core` unit tests (incl. day-by-day BS/AD cross-check 2000–2083) | 72 passing |
| `@samay/api` integration tests on real PostgreSQL 16 (RLS, auth, attendance, leave, billing, platform, webhooks, devices…) | 50 passing (stable over repeated runs) |
| `@samay/web` unit tests | 20 passing |
| `@samay/mobile` unit tests (offline queue/sync manager, helpers) | 39 passing |
| Typecheck (all packages) | passing |
| Web end-to-end in Chromium (register → onboarding → org → web check-in → live board → every page, EN + NE) | passing on dev servers and on the Docker production stack behind Caddy HTTPS |
| Production Docker stack (Postgres, migrations, API, worker, web, Caddy) | all services healthy locally |
| Android release APK (`com.digitalsolutionnepal.samay` 0.1.0) | builds; debug-signed; no background-location permission |
| Physical Android / iOS device testing | **NOT done** (no device or emulator available in the build environment) |
| iOS build | **NOT done** (requires macOS/Xcode or EAS) |
| Load testing | **NOT done** |

## Phase status
| Phase | Status |
|---|---|
| 1 Foundation (monorepo, core engine, schema+RLS, auth, onboarding, RBAC, employees) | ✅ done |
| 2 Core attendance (GPS/geofence with uncertainty, QR, web, breaks, offline sync, risk, mobile app) | ✅ implemented & tested server-side; mobile needs device QA |
| 3 Organization management (branches/departments/teams, shifts, policies, leave, holidays, corrections, dashboard, reports) | ✅ done |
| 4 Commercial SaaS (plans in DB, limits, billing lifecycle, Khalti/eSewa adapters, invoices, super admin, landing page, notifications) | 🟡 implemented; gateways need merchant credentials + sandbox runs; push notifications not wired |
| 5 Advanced (ID cards, certificates, biometric gateway API, API keys, webhooks, SOS) | 🟡 done except selfie/face verification (needs object storage) and a physical biometric gateway |
| 6 Production readiness | 🟡 deployment stack + docs ready; pen-test, device QA, load test, legal review pending |

## Known limitations / open items
1. **Calendar 2084 BS onward is provisional** (sources disagree). Publish verified month lengths via Platform → Calendar years once the official Panchanga is out.
2. **Nepali translations** are machine-assisted; native-speaker review needed for employee workflows before public launch.
3. **SMS / email / payments need accounts:** Sparrow SMS (OTP), Resend (email), Khalti/eSewa merchant keys. Without SMS, phone OTP returns `sms_unavailable`; email sign-up still works.
4. **Selfie & face verification** disabled until S3-compatible storage is configured (methods are refused, never faked).
5. **Push notifications** (Expo/FCM/APNs) not wired; in-app notifications work.
6. **Excel (.xlsx) export** not implemented; CSV with UTF-8 BOM opens in Excel. PDF via browser print.
7. **MFA (TOTP)** not implemented.
8. **Rate limiting** is per-instance memory; use Redis when running multiple API instances.
9. **Holiday catalogue** is empty by design; staff must enter verified official holidays.
10. **Statutory leave entitlements** start at 0; each organization configures them.
11. **VAT/invoice format** requires accountant confirmation (prices-include-VAT flag, IRD requirements).
12. **Android APK is debug-signed** (internal testing). Play Store needs an upload key (EAS or your own keystore). Package id `com.digitalsolutionnepal.samay` is a placeholder to confirm.
13. **Biometric devices:** no hardware tested; compatibility is not claimed.

## Roadmap (next)
- Deploy to the chosen VPS (`deploy/install.sh`), connect SMS + email providers, smoke-test with a pilot organization.
- Physical-device QA (Android low-end + iOS via TestFlight) using the checklist in `apps/mobile/README.md`.
- Push notifications, MFA, xlsx export, object storage + selfie verification.
- Load test check-in endpoints; materialised daily attendance table for large orgs.
- Payroll module (consumes daily attendance facts; BS salary periods; SSF/tax rules only from verified sources).
