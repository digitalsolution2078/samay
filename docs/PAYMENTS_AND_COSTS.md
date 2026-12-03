# Payments, Billing Policy & Infrastructure Cost Estimate

## 1. Pricing (stored in the database, editable by platform admins)
| Plan | Price | Active employees | Notes |
|---|---|---|---|
| Free | NPR 0 | 1–10 | 1 branch, core attendance, QR, offline, ID cards, SOS |
| Business | NPR 999 / month | 11–100 | multi-branch, advanced/scheduled reports, API, webhooks, biometric devices, certificates, branding (office logo, brand colour, 10 ID card designs), selfie (when storage is configured) |
| Enterprise | Contact us | 101+ | everything in Business, custom pricing, onboarding, integrations, priority support |

Enforcement: adding/reactivating an employee beyond the limit returns `402 employee_limit_reached`. Nothing is deleted or hidden when a plan lapses; an expired paid plan falls back to Free limits for **new** additions only, and exports stay available.

Lifecycle: `active → (period end) grace (configurable days, default 7) → expired`. Renewal reminders at 7/3/1 days. Downgrade = cancel at period end.

## 2. Gateways
| Gateway | Status | What is needed |
|---|---|---|
| Khalti (ePayment v2) | Adapter implemented: initiate + server-side lookup verification; amount must match | Merchant account, live secret key; sandbox test pass |
| eSewa (ePay v2) | Adapter implemented: HMAC-signed form + status-check verification | Merchant product code + secret; confirm current status-check host for production |
| Fonepay | Not implemented (adapter refuses) | Bank merchant agreement and Fonepay integration documentation |
| Bank transfer | Implemented (platform staff verify the bank statement, then record the payment; audited) | Company bank details on invoices |

Rules enforced in code: a payment is completed **only** after the gateway's own lookup/status API confirms it with the expected amount; redirect parameters are never trusted; applying a payment is idempotent; no simulated payments exist outside the test folder.

**Before go-live:** re-verify both adapters against the gateways' current official documentation and run end-to-end sandbox payments in staging.

### App stores
Selling the SaaS subscription *inside* the iOS/Android apps may trigger Apple/Google in-app-purchase rules. Current design: billing happens on the web portal only; the mobile app (an employee tool) shows no purchase UI. Confirm this with current App Store Review Guidelines 3.1 and Google Play Payments policy before submission.

### VAT / invoices (decision required)
- Invoice numbering: `SMY-<BS fiscal year>-<sequence>`.
- VAT is applied only when `SELLER_PAN` is set and the configured rate (default 13%) > 0; `pricesIncludeVat` (default true) decides whether NPR 999 is VAT-inclusive. **The product owner and accountant must confirm** registration status, whether published prices include VAT, and the IRD-compliant invoice format (and whether an electronic billing system registration is required).

## 3. Infrastructure cost estimate (indicative, USD, Dec 2026 list-price ranges — verify before purchase)
| Stage | Setup | Monthly |
|---|---|---|
| Launch (≤ 200 orgs / 5k employees) | 1 small VM or container service for API+worker (2 vCPU, 4 GB), managed PostgreSQL small tier with backups, web on Vercel hobby/pro or same VM, object storage ≈ 10 GB, transactional email, SMS OTP | **≈ $60–150** + SMS usage |
| Growth (≈ 2k orgs / 50k employees) | 2–3 API instances behind a load balancer, 1–2 workers, managed PostgreSQL medium (4 vCPU / 16 GB, read replica optional), Redis for rate limits, monitoring (Sentry/uptime) | **≈ $400–900** + SMS |
| Target (10k orgs / 100k+ employees) | autoscaled API, partitioned events table, dedicated reporting replica | **≈ $1.5k–4k** |

Main variable cost in Nepal: **SMS OTP** (priced per message by local aggregators). Reduce with email/Google sign-in and long-lived sessions. Push notifications via Expo are free at moderate volume.

Unit economics check: at NPR 999/month per Business org, ~5–10 paid orgs cover the launch infrastructure.
