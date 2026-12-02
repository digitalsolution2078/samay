/**
 * Small persistent values. The session token lives ONLY here (Keychain on iOS / Keystore-backed
 * EncryptedSharedPreferences on Android) with THIS_DEVICE_ONLY accessibility, so it is excluded from backups and
 * never copied to SQLite, logs or analytics.
 */
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import type { Prefs } from '../lib/format';

const OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

const K = {
  token: 'samay.session.token',
  user: 'samay.session.user',
  org: 'samay.active.org',
  prefs: 'samay.prefs',
  onboarded: 'samay.onboarded',
  installId: 'samay.install.id',
  dbKey: 'samay.db.key',
  invite: 'samay.pending.invite',
  server: 'samay.server.url',
} as const;

async function get(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key, OPTS);
  } catch {
    return null;
  }
}
async function set(key: string, value: string | null): Promise<void> {
  try {
    if (value === null) await SecureStore.deleteItemAsync(key, OPTS);
    else await SecureStore.setItemAsync(key, value, OPTS);
  } catch {
    // SecureStore can fail on some devices (e.g. keystore reset after a lock-screen change). The app keeps working
    // in memory; the user will be asked to sign in again on next launch.
  }
}

export interface StoredSession {
  token: string;
  userId: string;
  fullName: string;
}

export const secure = {
  loadServer: () => get(K.server),
  saveServer: (url: string | null) => set(K.server, url),
  async loadSession(): Promise<StoredSession | null> {
    const [token, user] = await Promise.all([get(K.token), get(K.user)]);
    if (!token || !user) return null;
    try {
      const u = JSON.parse(user) as { userId: string; fullName: string };
      return { token, userId: u.userId, fullName: u.fullName };
    } catch {
      return null;
    }
  },
  async saveSession(s: StoredSession | null) {
    await set(K.token, s?.token ?? null);
    await set(K.user, s ? JSON.stringify({ userId: s.userId, fullName: s.fullName }) : null);
  },
  loadOrg: () => get(K.org),
  saveOrg: (id: string | null) => set(K.org, id),
  async loadPrefs(): Promise<Partial<Prefs> | null> {
    const raw = await get(K.prefs);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Partial<Prefs>;
    } catch {
      return null;
    }
  },
  savePrefs: (p: Prefs) => set(K.prefs, JSON.stringify(p)),
  async isOnboarded() {
    return (await get(K.onboarded)) === '1';
  },
  setOnboarded: () => set(K.onboarded, '1'),
  loadInvite: () => get(K.invite),
  saveInvite: (token: string | null) => set(K.invite, token),

  /** Random per-install identifier (fallback device id). */
  async installId(): Promise<string> {
    const cur = await get(K.installId);
    if (cur) return cur;
    const id = Crypto.randomUUID();
    await set(K.installId, id);
    return id;
  },

  /** 256-bit key for the SQLCipher-encrypted offline queue, generated once per install. */
  async databaseKey(): Promise<string> {
    const cur = await get(K.dbKey);
    if (cur) return cur;
    const bytes = await Crypto.getRandomBytesAsync(32);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    await set(K.dbKey, hex);
    return hex;
  },
};
