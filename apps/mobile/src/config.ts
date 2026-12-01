import Constants from 'expo-constants';

/** API base URL (without /v1). EXPO_PUBLIC_API_URL is inlined at build time; app.config.ts `extra.apiUrl` is the fallback. */
export const apiBaseUrl: string =
  process.env.EXPO_PUBLIC_API_URL ?? (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ?? 'http://localhost:4000';

/** Offline records synced more than this long ago are removed from the phone (the server keeps them). */
export const SYNCED_RETENTION_MS = 7 * 24 * 3_600_000;
