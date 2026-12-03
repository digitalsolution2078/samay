# SAMAY — Organization Administrator Guide

## 1. Set up in 15 minutes
1. **Create organization** (web): name, province, weekly off (Saturday by default), head office location (use "current location" while standing in the office) and geofence radius (start with 100 m; urban buildings may need 150–200 m).
2. **Review the attendance policy** (Shifts → Policy): grace minutes, half-day/full-day thresholds, paid break, accuracy limit (default ±50 m), what to do at the geofence boundary (default: send to review), web attendance, offline window (default 72 h). Every change creates a new version; past days keep the rules they were recorded under.
3. **Shifts**: default "Office hours 10:00–17:00, Sun–Fri". Add night, split, flexible or rotating shifts; assign by employee or date range.
4. **Leave types**: entitlements start at **0** — SAMAY does not assume statutory values. Enter your organization's entitlements after checking the Labour Act and your employment contracts.
5. **Holidays**: import the SAMAY national/provincial catalogue for the year as *drafts*, review dates against the official notice, then **Publish**. Add organization or branch holidays.
6. **Employees**: add individually or import CSV (columns: `employee_code, full_name, phone, email, designation, department, branch, employment_type, working_mode, joining_date` or `joining_date_bs`). The preview shows every error and warning before anything is saved.
7. **Invite employees**: invitation link / QR, or share the organization code (you approve each request).
8. **QR display** (optional): Branches → Open QR display on an office monitor. Codes rotate every 30 s.

## 2. Daily operations
- **Overview / Live**: present, absent, late, on leave, not checked out, pending approvals, branch comparison.
- **Review queue**: events flagged for boundary uncertainty, offline sync, mock-location indicators, out-of-order sync or field approval. Approve or reject with a reason. A flag is a prompt to check, not proof of misconduct.
- **Corrections** and **Leave**: approve/reject with notes; multi-level approvals require different approvers.
- **Manual attendance**: for device failures; always requires a note and is audited. You cannot record your own.

## 3. Reports
- Period: BS month (default), AD month or custom range; filters by branch, department, team, designation, working mode, shift, status.
- Attendance % = attended days ÷ (scheduled working days − approved leave) × 100; holidays and weekly offs excluded; half day = 0.5. Optional: count paid leave as present.
- Export CSV (opens in Excel with Nepali text) or print to PDF.

## 4. Roles
| Role | Scope |
|---|---|
| Owner | Everything, billing, ownership transfer |
| HR Administrator | Employees, attendance, leave, shifts, holidays, reports, ID cards, certificates |
| Branch Manager | Employees and approvals in assigned branches |
| Team Manager | Employees and approvals in assigned teams |
| Employee | Self-service only |
Custom roles can combine permissions, never beyond your own, and never billing/role management/ownership transfer.

## 5. Billing
Free: up to 10 active employees. Business (NPR 999/month): 11–100, multi-branch, integrations. Enterprise: contact sales. Deactivated employees do not count. If you exceed the limit, existing data stays; you just cannot add more until you upgrade or deactivate.

## 6. Branding & ID card design (Business and Enterprise)
Admin → **Branding & ID design** (owner or anyone with `org.manage`):
1. **Office logo** — PNG, JPEG or WebP up to 256 KB; a square logo with a transparent background prints best.
2. **Brand colour** — colour picker, hex code or a preset (Nepal crimson `#DC143C` and blue `#003893` first). Light colours automatically switch card text to dark for readability.
3. **ID card design** — choose one of 10 designs (7 portrait, 3 landscape). The live preview uses your logo and colour.

Saving applies the design to every employee's card in the app and on the website immediately; existing cards do not need to be re-issued. Cards print at real ID-1 size (85.6 × 54 mm). On the Free plan you can preview all designs, but cards keep the standard SAMAY look. If a paid plan lapses, your choices are kept and come back on renewal.

API: `PATCH /v1/org` (`brandColor`, `idCardTemplate`), `PUT /v1/org/logo` (`{ "dataBase64": "..." }`), `DELETE /v1/org/logo`. Without the plan feature these return `402 feature_not_in_plan`.

## 7. Privacy obligations
Tell employees what is collected and why (location only at check-in/out). Limit `attendance.location.read` to people who need it. Keep the location retention period as short as your dispute process allows.
