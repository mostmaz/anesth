// Small key/value store backed by the device keystore (Android Keystore / iOS
// Keychain) through react-native-keychain. Values are encrypted at rest.
//
// Defensive like notifications/fcm.ts: if the native module is not in the build
// (a JS-only reload, or the library failed to link), every call quietly does
// nothing and the app behaves as it did before — nothing is remembered.
import { Platform } from 'react-native';

function keychain(): any | null {
  try {
    // Lazy require so a missing native module cannot crash app start-up.
    const mod = require('react-native-keychain');
    return mod && typeof mod.setGenericPassword === 'function' ? mod : null;
  } catch {
    return null;
  }
}

const service = (key: string) => `icu.manager.${key}`;

function options(kc: any, key: string) {
  const base: Record<string, any> = { service: service(key) };
  if (Platform.OS === 'android') {
    // Hardware-backed encryption without a biometric prompt on every read.
    if (kc.STORAGE_TYPE?.AES_GCM_NO_AUTH) base.storage = kc.STORAGE_TYPE.AES_GCM_NO_AUTH;
  } else if (kc.ACCESSIBLE?.WHEN_UNLOCKED_THIS_DEVICE_ONLY) {
    // Not included in backups and not readable while the phone is locked.
    base.accessible = kc.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY;
  }
  return base;
}

export function secureStoreAvailable(): boolean {
  return keychain() !== null;
}

export async function secureGet(key: string): Promise<string | null> {
  const kc = keychain();
  if (!kc) return null;
  try {
    const found = await kc.getGenericPassword({ service: service(key) });
    return found && typeof found.password === 'string' ? found.password : null;
  } catch {
    return null;
  }
}

export async function secureSet(key: string, value: string): Promise<boolean> {
  const kc = keychain();
  if (!kc) return false;
  try {
    await kc.setGenericPassword('icu', value, options(kc, key));
    return true;
  } catch {
    return false;
  }
}

export async function secureRemove(key: string): Promise<void> {
  const kc = keychain();
  if (!kc) return;
  try {
    await kc.resetGenericPassword({ service: service(key) });
  } catch {
    // nothing stored, or the store is unavailable
  }
}
