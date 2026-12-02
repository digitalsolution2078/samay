import Constants from 'expo-constants';

/** API base URL (without /v1). EXPO_PUBLIC_API_URL is inlined at build time; app.config.ts `extra.apiUrl` is the fallback. */
export const defaultApiBaseUrl: string =
  process.env.EXPO_PUBLIC_API_URL ?? (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ?? 'http://localhost:4000';

/**
 * Server address chosen on the sign-in screen (stored on the device). Lets one APK be used against a test
 * server and later the production server without rebuilding.
 */
let serverOverride: string | null = null;
export function setServerOverride(url: string | null): void {
  serverOverride = url ? url.replace(/\/+$/, '') : null;
}
export function getApiBaseUrl(): string {
  return serverOverride ?? defaultApiBaseUrl;
}
/** Accepts http(s)://host[:port] only. */
export function normalizeServerUrl(input: string): string | null {
  const v = input.trim().replace(/\/+$/, '');
  if (!v) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return `${u.protocol}//${u.host}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    return null;
  }
}

/** Offline records synced more than this long ago are removed from the phone (the server keeps them). */
export const SYNCED_RETENTION_MS = 7 * 24 * 3_600_000;
