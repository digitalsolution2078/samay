'use client';

import type { ReactNode } from 'react';
import { RequirePerm } from '@/components/Guard';
import { Alert, Badge, Card, CopyButton, LinkButton, PageHeader } from '@/components/ui';
import { usePrefs } from '@/lib/prefs';

/**
 * In-product API reference for organization admins. Every example below was produced against the real API
 * (responses trimmed to one item). The full machine-readable reference is the OpenAPI document at `${base}/docs/json`.
 */

const SCOPES: Array<{ scope: string; grants: string }> = [
  { scope: 'employees.read', grants: 'Employee directory and profiles (no salary/ID numbers)' },
  { scope: 'attendance.read', grants: 'Attendance events (check-in/out, breaks) with verification status' },
  { scope: 'reports.read', grants: 'Monthly/period summaries for payroll, JSON or CSV' },
  { scope: 'leave.read', grants: 'Leave requests and their status' },
  { scope: 'branches.read', grants: 'Branches (offices) and employee counts' },
  { scope: 'holidays.read', grants: 'Published holidays and weekly off days' },
];

const ENDPOINTS: Array<{ path: string; scope: string; params: string; note?: string }> = [
  { path: '/v1/employees', scope: 'employees.read', params: 'status=active|inactive|terminated|all, q, branchId, departmentId, teamId, page, pageSize' },
  { path: '/v1/employees/{id}', scope: 'employees.read', params: '—', note: 'Profile plus change history' },
  { path: '/v1/attendance/events', scope: 'attendance.read', params: 'from*, to* (YYYY-MM-DD), employeeId, branchId, status, flagged, page, pageSize' },
  { path: '/v1/reports/attendance', scope: 'reports.read', params: 'period=bs_month|ad_month|range, year, month, from, to, branchId, departmentId, employeeId, format=json|csv', note: 'Payroll input' },
  { path: '/v1/leave/requests', scope: 'leave.read', params: 'status=pending|approved|rejected|cancelled|all, from, to' },
  { path: '/v1/branches', scope: 'branches.read', params: '—' },
  { path: '/v1/holidays', scope: 'holidays.read', params: 'from*, to*' },
  { path: '/v1/calendar/convert', scope: 'none (public)', params: 'ad=YYYY-MM-DD or bs=YYYY-MM-DD' },
];

const EVENTS = [
  'employee.created', 'employee.updated', 'employee.deactivated',
  'attendance.checked_in', 'attendance.checked_out', 'attendance.flagged', 'attendance.corrected',
  'leave.requested', 'leave.approved', 'leave.rejected', 'subscription.updated',
];

const STATUSES: Array<[string, string]> = [
  ['400', 'Validation failed — see error.details'],
  ['401', 'Missing, wrong, expired or revoked key'],
  ['402', 'Feature not in your plan (API access needs Business or above)'],
  ['403', 'The key lacks the scope for this endpoint'],
  ['404', 'Not found (also returned for another organization\'s IDs)'],
  ['409', 'State conflict'],
  ['429', 'Rate limit — wait for the retry-after header'],
];

function Code({ children, lang }: { children: string; lang?: string }) {
  return (
    <div className="mt-2 mb-4 overflow-hidden rounded-lg border border-line bg-surface-alt">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5">
        <span className="font-mono text-xs text-muted">{lang ?? ''}</span>
        <CopyButton text={children} />
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed">
        <code>{children}</code>
      </pre>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <Card title={title}>
        <div className="space-y-3 text-sm leading-relaxed">{children}</div>
      </Card>
    </section>
  );
}

function M({ children }: { children: ReactNode }) {
  return <code className="rounded bg-surface-alt px-1.5 py-0.5 font-mono text-[13px]">{children}</code>;
}

function Docs({ apiBase }: { apiBase: string | null }) {
  const { t } = usePrefs();
  const base = apiBase ?? 'https://api.your-domain.com';

  const nav: Array<[string, string]> = [
    ['quickstart', t('apidocs.quickstart')],
    ['auth', t('apidocs.auth')],
    ['endpoints', t('apidocs.endpoints')],
    ['nepal', t('apidocs.nepal')],
    ['errors', t('apidocs.errors')],
    ['limits', t('apidocs.limits')],
    ['webhooks', t('apidocs.webhooks')],
    ['security', t('apidocs.security')],
  ];

  return (
    <>
      <PageHeader
        title={t('apidocs.nav')}
        subtitle={t('apidocs.subtitle')}
        actions={
          <>
            <LinkButton href="/app/integrations" variant="secondary" size="sm">{t('apidocs.manageKeys')}</LinkButton>
            {apiBase && (
              <>
                <LinkButton href={`${apiBase}/docs`} variant="secondary" size="sm" target="_blank" rel="noopener">{t('apidocs.swagger')} ↗</LinkButton>
                <LinkButton href={`${apiBase}/docs/json`} variant="secondary" size="sm" target="_blank" rel="noopener">{t('apidocs.openapi')}</LinkButton>
              </>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label={t('apidocs.contents')} className="hidden lg:block">
          <div className="sticky top-20">
            <p className="pb-2 text-xs font-semibold tracking-wide text-muted uppercase">{t('apidocs.contents')}</p>
            <ul className="space-y-1 text-sm">
              {nav.map(([id, label]) => (
                <li key={id}>
                  <a href={`#${id}`} className="block rounded px-2 py-1 text-muted hover:bg-surface-alt hover:text-fg">{label}</a>
                </li>
              ))}
            </ul>
          </div>
        </nav>

        <div className="min-w-0 space-y-6">
          <Card>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-semibold">{t('apidocs.baseUrl')}</span>
              <M>{base}</M>
              <CopyButton text={base} />
              <Badge tone="brand">v1</Badge>
              <Badge>Read-only</Badge>
              <Badge tone="info">Business plan</Badge>
            </div>
            {!apiBase && (
              <p className="mt-3 text-sm text-muted">
                Replace <M>https://api.your-domain.com</M> with your SAMAY API address. Server operators: set <M>PUBLIC_API_URL</M> for the website to show it here.
              </p>
            )}
            <p className="mt-3 text-sm text-muted">{t('apidocs.englishNote')}</p>
          </Card>

          <Section id="quickstart" title={t('apidocs.quickstart')}>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Open <b>Integrations → Create API key</b>, give it a name (e.g. “Payroll”) and only the scopes it needs.</li>
              <li>Copy the key (starts with <M>smy_</M>). It is shown once — store it in your server’s secret store.</li>
              <li>Call the API from your server with the <M>X-Api-Key</M> header:</li>
            </ol>
            <Code lang="bash">{`curl "${base}/v1/employees?status=active&pageSize=50" \\
  -H "X-Api-Key: smy_your_key_here"`}</Code>
            <p>Response (one item shown):</p>
            <Code lang="json">{`{
  "employees": [
    {
      "id": "0b468db6-a263-4c0f-a712-5ee934c71902",
      "employeeCode": "HT-387",
      "fullName": "Anita Gurung",
      "designation": "Sales Executive",
      "departmentName": null,
      "branchName": null,
      "employmentType": "full_time",
      "status": "active",
      "workingMode": "office",
      "shiftName": "Office hours",
      "hasAccount": false
    }
  ],
  "total": 6, "page": 1, "pageSize": 50
}`}</Code>
          </Section>

          <Section id="auth" title={t('apidocs.auth')}>
            <p>
              Send the key in the <M>X-Api-Key</M> header on every request. The key belongs to one organization, so no organization ID is needed.
              Keys are read-only: they can never record attendance, approve leave or change data.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-muted">
                  <tr><th className="py-2 pr-4 font-medium">Scope</th><th className="py-2 font-medium">Allows reading</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {SCOPES.map((s) => (
                    <tr key={s.scope}><td className="py-2 pr-4"><M>{s.scope}</M></td><td className="py-2">{s.grants}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-muted">Keys can be given an expiry and revoked at any time under Integrations; “Last used” shows when each key was last seen.</p>
          </Section>

          <Section id="endpoints" title={t('apidocs.endpoints')}>
            <p>All endpoints are <M>GET</M>. <M>*</M> = required. Unknown response fields may be added at any time — ignore fields you don’t use.</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-muted">
                  <tr><th className="py-2 pr-4 font-medium">Path</th><th className="py-2 pr-4 font-medium">Scope</th><th className="py-2 font-medium">Query parameters</th></tr>
                </thead>
                <tbody className="divide-y divide-line align-top">
                  {ENDPOINTS.map((e) => (
                    <tr key={e.path}>
                      <td className="py-2 pr-4"><M>{e.path}</M>{e.note && <div className="mt-1 text-xs text-muted">{e.note}</div>}</td>
                      <td className="py-2 pr-4 whitespace-nowrap">{e.scope}</td>
                      <td className="py-2 font-mono text-[12px] text-muted">{e.params}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className="pt-2 font-semibold">Monthly payroll summary</h3>
            <p>Attendance totals per employee for one Bikram Sambat month (here Mangsir 2083). Use <M>format=csv</M> for a spreadsheet.</p>
            <Code lang="bash">{`curl "${base}/v1/reports/attendance?period=bs_month&year=2083&month=8" \\
  -H "X-Api-Key: smy_your_key_here"`}</Code>
            <Code lang="json">{`{
  "range": { "start": "2026-11-17", "end": "2026-12-15", "label": "BS 2083-08" },
  "calculationMethod": "attendance % = attended days ÷ (scheduled working days − approved leave days) × 100; holidays and weekly offs excluded; half day = 0.5",
  "employees": [
    {
      "employeeCode": "HT-014",
      "fullName": "Sita Sharma",
      "summary": {
        "scheduledDays": 14, "presentDays": 10, "lateDays": 0, "halfDays": 3,
        "absentDays": 0, "leaveDays": 1, "holidays": 0, "weeklyOffs": 4,
        "incompleteDays": 0, "workedMinutes": 6134, "overtimeMinutes": 0,
        "lateMinutes": 21, "earlyLeaveMinutes": 0, "attendancePercent": 88.5
      }
    }
  ],
  "totals": { "...": "same fields, all employees" }
}`}</Code>

            <h3 className="pt-2 font-semibold">Python — save the month as CSV</h3>
            <Code lang="python">{`import requests

r = requests.get(
    "${base}/v1/reports/attendance",
    params={"period": "bs_month", "year": 2083, "month": 8, "format": "csv"},
    headers={"X-Api-Key": "smy_your_key_here"},
    timeout=30,
)
r.raise_for_status()
open("hajiri-2083-08.csv", "wb").write(r.content)`}</Code>

            <h3 className="pt-2 font-semibold">Node.js — attendance events for a day</h3>
            <Code lang="javascript">{`const res = await fetch(
  "${base}/v1/attendance/events?from=2026-12-02&to=2026-12-02&pageSize=200",
  { headers: { "X-Api-Key": process.env.SAMAY_API_KEY } },
);
if (!res.ok) throw new Error((await res.json()).error.code);
const { events } = await res.json();
// each event: { employeeCode, fullName, type: "check_in" | "check_out" | "break_start" | "break_end",
//               occurredAt (UTC ISO), workDate (YYYY-MM-DD, local), verificationStatus, geofenceResult, ... }`}</Code>
          </Section>

          <Section id="nepal" title={t('apidocs.nepal')}>
            <ul className="list-disc space-y-1 pl-5">
              <li>Timestamps (<M>occurredAt</M>, <M>createdAt</M>) are UTC ISO 8601. Convert to Nepal Time (UTC+05:45, <M>Asia/Kathmandu</M>) for display.</li>
              <li>Date parameters and <M>workDate</M> are AD dates <M>YYYY-MM-DD</M> in the organization’s time zone. A night shift is counted on the date it started.</li>
              <li>For BS months use <M>period=bs_month&year=2083&month=8</M> (month 1 = Baisakh … 12 = Chaitra). Use <M>ad_month</M> or <M>range</M> for Gregorian periods.</li>
              <li>Convert any date: <M>GET /v1/calendar/convert?ad=2026-12-03</M> → <M>{'{"ad":"2026-12-03","bs":"2083-08-17","provisional":false}'}</M>.</li>
              <li><M>/v1/holidays</M> also returns <M>weeklyOff</M> (0 = Sunday … 6 = Saturday).</li>
            </ul>
          </Section>

          <Section id="errors" title={t('apidocs.errors')}>
            <p>Errors always have the same shape. <M>code</M> is stable — branch on it; <M>message</M> is for people.</p>
            <Code lang="json">{`{ "error": { "code": "forbidden", "message": "You do not have permission to do this" } }`}</Code>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <tbody className="divide-y divide-line">
                  {STATUSES.map(([s, d]) => (
                    <tr key={s}><td className="py-2 pr-4 font-mono">{s}</td><td className="py-2">{d}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section id="limits" title={t('apidocs.limits')}>
            <ul className="list-disc space-y-1 pl-5">
              <li>Lists accept <M>page</M> (from 1) and <M>pageSize</M> (up to 200). Keep requesting the next page until you receive fewer items than <M>pageSize</M>.</li>
              <li>Up to <b>300 requests per minute per API key</b>. Over the limit you get <M>429</M> with a <M>retry-after</M> header (seconds).</li>
              <li>For daily syncs, prefer one report call per month over thousands of event calls, or use webhooks for real-time updates.</li>
            </ul>
          </Section>

          <Section id="webhooks" title={t('apidocs.webhooks')}>
            <p>Instead of polling, SAMAY can <M>POST</M> events to your HTTPS URL. Add an endpoint under Integrations and choose events:</p>
            <div className="flex flex-wrap gap-1.5">
              {EVENTS.map((e) => <Badge key={e}>{e}</Badge>)}
            </div>
            <p>Each delivery has the body <M>{'{ id, event, created_at, data }'}</M> and these headers:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li><M>X-Samay-Signature: t=&lt;unix seconds&gt;,v1=&lt;hex&gt;</M> — HMAC-SHA256 of <M>{'`${t}.${rawBody}`'}</M> with your endpoint secret</li>
              <li><M>X-Samay-Delivery</M> — delivery ID; store it and ignore repeats</li>
            </ul>
            <p>Reply with any 2xx within 10 seconds. Otherwise SAMAY retries after 30 s, 2 min, 10 min, 1 h and 6 h, then marks the delivery failed (visible under Integrations).</p>
            <h3 className="pt-2 font-semibold">Verify the signature — Node.js</h3>
            <Code lang="javascript">{`import { createHmac, timingSafeEqual } from "node:crypto";

export function verifySamay(rawBody, header, secret) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false; // older than 5 min
  const expected = createHmac("sha256", secret).update(\`\${parts.t}.\${rawBody}\`).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(parts.v1 ?? "");
  return a.length === b.length && timingSafeEqual(a, b);
}`}</Code>
            <h3 className="pt-2 font-semibold">Verify the signature — PHP</h3>
            <Code lang="php">{`$raw = file_get_contents('php://input');
parse_str(str_replace(',', '&', $_SERVER['HTTP_X_SAMAY_SIGNATURE'] ?? ''), $sig);
if (abs(time() - (int) ($sig['t'] ?? 0)) > 300) { http_response_code(400); exit; }
$expected = hash_hmac('sha256', $sig['t'] . '.' . $raw, getenv('SAMAY_WEBHOOK_SECRET'));
if (!hash_equals($expected, $sig['v1'] ?? '')) { http_response_code(401); exit; }
$event = json_decode($raw, true);   // $event['event'], $event['data']
http_response_code(200);`}</Code>
            <p className="text-muted">Always verify against the raw request body, before any JSON parsing or re-encoding.</p>
          </Section>

          <Section id="security" title={t('apidocs.security')}>
            <ul className="list-disc space-y-1 pl-5">
              <li>Call the API only from your server. Never put a key in a mobile app, website JavaScript or a public repository.</li>
              <li>Create one key per system (payroll, HR, BI) with the fewest scopes, and set an expiry.</li>
              <li>Revoke a key immediately if it may have leaked, then create a new one.</li>
              <li>Employee data is personal data: store only what you need and restrict who can see it.</li>
            </ul>
          </Section>

          <Alert tone="info">
            Need help with an integration? Use <b>Help</b> in the menu to contact Digital Solution Pvt. Ltd.
          </Alert>
        </div>
      </div>
    </>
  );
}

export function ApiDocs({ apiBase }: { apiBase: string | null }) {
  return (
    <RequirePerm perm="integrations.manage">
      <Docs apiBase={apiBase} />
    </RequirePerm>
  );
}
