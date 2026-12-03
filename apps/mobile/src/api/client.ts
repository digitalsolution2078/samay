/**
 * SAMAY API client. Pure TypeScript (no React Native imports) so it can be unit-tested with a fake fetch.
 *
 * - Base path `/v1`, `Authorization: Bearer <token>`, tenant header `X-Org-Id`.
 * - Errors come back as `{ error: { code, message, details } }` → thrown as `ApiError`.
 * - Anything that means "the request may not have reached the server" (DNS, no route, TLS, timeout, abort)
 *   is thrown as `NetworkError`. Attendance submissions treat NetworkError as "queue offline and retry later";
 *   this is safe because every attendance event carries an idempotent clientEventId.
 */
import type {
  AttendanceEventBody,
  Correction,
  CorrectionRequestBody,
  DeviceInfo,
  EventResponse,
  HistoryResponse,
  Branding,
  IdCard,
  InvitationPreview,
  JoinResponse,
  LeaveBalancesResponse,
  LeaveRequest,
  LeaveRequestBody,
  MeResponse,
  NotificationItem,
  ServerPreferences,
  SessionItem,
  SessionResponse,
  SosResponse,
  SyncRequest,
  SyncResponse,
  TodayResponse,
} from './types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class NetworkError extends Error {
  constructor(
    message: string,
    public readonly reason: 'offline' | 'timeout' | 'unreachable',
  ) {
    super(message);
    this.name = 'NetworkError';
  }
}

export const isNetworkError = (e: unknown): e is NetworkError => e instanceof NetworkError;
export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{
  status: number;
  ok: boolean;
  text(): Promise<string>;
}>;

export interface ApiClientOptions {
  baseUrl: string;
  getToken: () => string | null;
  getOrgId: () => string | null;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  /** Device clock (for the x-device-time header). Injectable for tests. */
  now?: () => Date;
  appVersion?: string;
  deviceId?: () => string | null;
  /** Called on 401 so the app can drop the session. */
  onUnauthorized?: () => void;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  body?: unknown;
  /** Send X-Org-Id (default true when an org is selected). */
  org?: boolean | string;
  auth?: boolean;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/v1${path.startsWith('/') ? path : `/${path}`}`;
}

export function query(params: Record<string, string | number | boolean | undefined | null>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

export class ApiClient {
  private readonly fetchImpl: FetchLike;
  constructor(private readonly opts: ApiClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init as RequestInit) as unknown as ReturnType<FetchLike>);
  }

  async request<T>(path: string, o: RequestOptions = {}): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json', ...(o.headers ?? {}) };
    if (o.body !== undefined) headers['content-type'] = 'application/json';
    const token = o.auth === false ? null : this.opts.getToken();
    if (token) headers.authorization = `Bearer ${token}`;
    const orgId = typeof o.org === 'string' ? o.org : o.org === false ? null : this.opts.getOrgId();
    if (orgId) headers['x-org-id'] = orgId;
    if (this.opts.appVersion) headers['x-app-version'] = this.opts.appVersion;
    const dev = this.opts.deviceId?.();
    if (dev) headers['x-device-id'] = dev;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    const timeoutMs = o.timeoutMs ?? this.opts.timeoutMs ?? 20_000;
    let timedOut = false;
    const timer = controller
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : undefined;
    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await this.fetchImpl(joinUrl(this.opts.baseUrl, path), {
        method: o.method ?? 'GET',
        headers,
        body: o.body === undefined ? undefined : JSON.stringify(o.body),
        signal: controller?.signal,
      });
    } catch (e) {
      throw new NetworkError(e instanceof Error ? e.message : 'Network request failed', timedOut ? 'timeout' : 'unreachable');
    } finally {
      if (timer) clearTimeout(timer);
    }
    let text = '';
    try {
      text = await res.text();
    } catch (e) {
      // The connection dropped while reading the body: the server may or may not have processed the request.
      throw new NetworkError(e instanceof Error ? e.message : 'Connection lost', 'unreachable');
    }
    let json: unknown = undefined;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
    }
    if (!res.ok) {
      const err = (json as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
      // Only a rejected *session* means signed out; a 401 from sign-in itself is just wrong credentials.
      if (res.status === 401 && token) this.opts.onUnauthorized?.();
      throw new ApiError(res.status, err?.code ?? `http_${res.status}`, err?.message ?? `Request failed (${res.status})`, err?.details);
    }
    return json as T;
  }

  // ------------------------------------------------------------------ auth
  login(email: string, password: string, device?: DeviceInfo) {
    return this.request<SessionResponse>('/auth/login', { method: 'POST', body: { email, password, device }, auth: false, org: false });
  }
  requestOtp(phone: string) {
    return this.request<{ ok: true; expiresInSeconds: number }>('/auth/otp/request', { method: 'POST', body: { phone }, auth: false, org: false });
  }
  verifyOtp(phone: string, code: string, device?: DeviceInfo, fullName?: string) {
    return this.request<SessionResponse>('/auth/otp/verify', { method: 'POST', body: { phone, code, device, fullName }, auth: false, org: false });
  }
  logout() {
    return this.request<{ ok: true }>('/auth/logout', { method: 'POST', org: false });
  }
  sessions() {
    return this.request<{ sessions: SessionItem[] }>('/auth/sessions', { org: false });
  }
  revokeSession(id: string) {
    return this.request<{ revoked: boolean }>(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE', org: false });
  }

  // ------------------------------------------------------------------ me / org membership
  /** Permanently deletes the signed-in account (anonymises the user; employment records stay with the employer). */
  deleteAccount() {
    return this.request<{ ok: true }>('/me', { method: 'DELETE', body: { confirm: 'DELETE' }, org: false });
  }
  me() {
    return this.request<MeResponse>('/me', { org: false });
  }
  updatePreferences(p: ServerPreferences & { onboardingCompleted?: boolean }) {
    return this.request<ServerPreferences>('/me/preferences', { method: 'PATCH', body: p, org: false });
  }
  notifications(limit = 50) {
    return this.request<{ notifications: NotificationItem[] }>(`/me/notifications${query({ limit })}`, { org: false });
  }
  markNotificationsRead(ids?: string[]) {
    return this.request<{ updated: number }>('/me/notifications/read', { method: 'POST', body: ids ? { ids } : { all: true }, org: false });
  }
  joinByCode(code: string, message?: string) {
    return this.request<JoinResponse>('/orgs/join', { method: 'POST', body: { code, message }, org: false });
  }
  invitation(token: string) {
    return this.request<InvitationPreview>(`/invitations/${encodeURIComponent(token)}`, { auth: false, org: false });
  }
  acceptInvitation(token: string) {
    return this.request<{ orgId: string; employeeId: string | null }>('/invitations/accept', { method: 'POST', body: { token }, org: false });
  }

  // ------------------------------------------------------------------ attendance
  today(orgId?: string) {
    return this.request<TodayResponse>('/attendance/me/today', { org: orgId ?? true });
  }
  postEvent(body: AttendanceEventBody, orgId?: string) {
    const now = (this.opts.now ?? (() => new Date()))();
    return this.request<EventResponse>('/attendance/events', {
      method: 'POST',
      body,
      org: orgId ?? true,
      headers: { 'x-device-time': now.toISOString() },
    });
  }
  sync(orgId: string, body: SyncRequest) {
    return this.request<SyncResponse>('/attendance/sync', { method: 'POST', body, org: orgId, timeoutMs: 45_000 });
  }
  history(from: string, to: string) {
    return this.request<HistoryResponse>(`/attendance/me/history${query({ from, to })}`);
  }
  requestCorrection(body: CorrectionRequestBody) {
    return this.request<{ id: string; status: 'pending' }>('/corrections', { method: 'POST', body });
  }
  myCorrections() {
    return this.request<{ corrections: Correction[] }>(`/corrections${query({ status: 'all', mine: true })}`);
  }

  // ------------------------------------------------------------------ leave
  leaveBalances() {
    return this.request<LeaveBalancesResponse>('/leave/balances');
  }
  myLeaveRequests() {
    return this.request<{ requests: LeaveRequest[] }>(`/leave/requests${query({ status: 'all', mine: true })}`);
  }
  requestLeave(body: LeaveRequestBody) {
    return this.request<LeaveRequest>('/leave/requests', { method: 'POST', body });
  }
  cancelLeave(id: string) {
    return this.request<{ ok: true }>(`/leave/requests/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} });
  }

  // ------------------------------------------------------------------ profile extras
  myIdCard() {
    return this.request<{ card: IdCard | null; branding?: Branding }>('/id-cards/me');
  }
  sendSos(body: { message?: string; shareLocation: boolean; location?: { lat: number; lng: number; accuracyM: number } }) {
    return this.request<SosResponse>('/sos', { method: 'POST', body, timeoutMs: 30_000 });
  }
}
