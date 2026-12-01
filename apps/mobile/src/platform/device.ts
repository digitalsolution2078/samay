/**
 * Device identity for the server's optional device binding (`deviceRestriction` policy).
 *
 * The raw platform identifier (Android ANDROID_ID — per app-signing-key/user; iOS identifierForVendor) is hashed
 * with SHA-256 before it leaves the phone, so the server stores a stable pseudonymous id, not the raw OS id.
 * Falls back to a random per-install id kept in SecureStore. Note: IDFV changes if all of the vendor's apps are
 * removed, and ANDROID_ID changes on factory reset — the admin re-binds the device in those cases.
 */
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import type { DeviceInfo } from '../api/types';
import { secure } from './secure';

let cached: string | null = null;

export async function getDeviceId(): Promise<string> {
  if (cached) return cached;
  let raw: string | null = null;
  try {
    if (Platform.OS === 'android') raw = Application.getAndroidId();
    else if (Platform.OS === 'ios') raw = await Application.getIosIdForVendorAsync();
  } catch {
    raw = null;
  }
  if (!raw) raw = `install:${await secure.installId()}`;
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `samay:${raw}`);
  cached = `${Platform.OS}:${digest.slice(0, 48)}`;
  return cached;
}

/** Only for already-resolved ids (synchronous header use). */
export const peekDeviceId = () => cached;

export function deviceInfo(): DeviceInfo {
  // Model name only — never the user-assigned device name, which often contains a person's name.
  return { name: Device.modelName ?? undefined, platform: Platform.OS === 'ios' ? 'ios' : 'android' };
}

export const appVersion: string = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '0.0.0';
