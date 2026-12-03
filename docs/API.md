# SAMAY API — Integration Guide

- Base URL: `https://<api-host>/v1` · OpenAPI 3: `docs/openapi.json` (regenerate with `pnpm --filter @samay/api exec tsx scripts/export-openapi.ts`) · Interactive docs: `/docs` on any running API.
- Versioning: the URL prefix (`/v1`). Breaking changes ship as `/v2`; additive fields may appear at any time — ignore unknown fields.

## Authentication
| Client | Header |
|---|---|
| Apps / users | `Authorization: Bearer <session token>` + `X-Org-Id: <organization uuid>` |
| Integrations (payroll, HR, accounting) | `X-Api-Key: smy_…` (organization is implied by the key) |
| Biometric gateway | `X-Device-Key: smyd_…` (only `POST /v1/devices/ingest`) |

Admins can also read this guide inside the product: **Admin → API documentation** (`/app/api-docs`).

API keys are created in **Integrations** by users with `integrations.manage` (Business plan or above). Scopes: `employees.read`, `attendance.read`, `leave.read`, `reports.read`, `branches.read`, `holidays.read`. Keys are shown once, can expire, and can be revoked. API keys can never record attendance.

## Errors
```json
{ "error": { "code": "outside_geofence", "message": "You are 412 m outside the allowed area of Head Office", "details": { "distanceM": 512.3, "radiusM": 100, "accuracyM": 12 } } }
```
`code` is stable and machine-readable; `message` is for humans. Common statuses: 400 validation, 401 auth, 402 plan limit / feature, 403 permission, 404 not found (also used for other tenants' ids), 409 state conflict, 422 attendance verification failure, 429 rate limit.

## Idempotency
- Attendance events: client-generated `clientEventId` (UUID). Re-sending returns `200 {duplicate: true}` with the original event.
- Offline sync (`POST /v1/attendance/sync`): each event independently idempotent; per-event results `accepted | duplicate | rejected(code)`.
- Device ingest: punches are keyed by device + device user + timestamp.

## Pagination
List endpoints accept `page` (1-based) and `pageSize` (≤ 200) and return `total` where cheap.

## Key endpoints for integrations
| Need | Endpoint |
|---|---|
| Employee directory | `GET /v1/employees?status=active&page=1` |
| Attendance events | `GET /v1/attendance/events?from=YYYY-MM-DD&to=YYYY-MM-DD` |
| Monthly summary (payroll input) | `GET /v1/reports/attendance?period=bs_month&year=2083&month=8` (`format=csv` available) |
| Leave | `GET /v1/leave/requests?status=approved&from=&to=` |
| Holidays | `GET /v1/holidays?from=&to=` |
| BS/AD conversion | `GET /v1/calendar/convert?ad=2026-12-01` |

Summary fields per employee: scheduled/present/late/half/absent/leave days, worked & overtime minutes, late/early minutes, attendance % (method documented in the response).

## Webhooks
Events: `employee.created`, `employee.updated`, `employee.deactivated`, `attendance.checked_in`, `attendance.checked_out`, `attendance.flagged`, `attendance.corrected`, `leave.requested`, `leave.approved`, `leave.rejected`, `subscription.updated`.

Delivery: `POST` JSON `{ id, event, created_at, data }` with headers `X-Samay-Signature: t=<unix>,v1=<hex>` and `X-Samay-Delivery: <id>`. Verify:
```js
import { createHmac, timingSafeEqual } from 'node:crypto';
function verify(rawBody, header, secret) {
  const { t, v1 } = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;           // replay window
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}
```
Respond 2xx within 10 s. Non-2xx is retried after 30 s, 2 min, 10 min, 1 h, 6 h, then marked failed (visible under Integrations). Deduplicate on `X-Samay-Delivery` / payload `id`.

## Rate limits
300 req/min per credential (API key, session or device key; anonymous traffic per IP); stricter limits on auth, OTP, check-in, sync and inquiry endpoints. `429` includes `retry-after`.
