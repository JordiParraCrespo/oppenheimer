import type { IStorageService } from '@oppenheimer/frontend-core';
import * as SecureStore from 'expo-secure-store';

/** Secrets only. Preferences live in MMKV (`lib/storage/mmkv.ts`). */
const AUTH_KEYS = ['accessToken', 'refreshToken'] as const;

/**
 * The secure store takes letters, digits, `.`, `-` and `_` in a key and
 * throws on anything else. The kernel keeps an account's values under
 * `<user id>:<key>`, so every other character becomes `_`.
 */
function storable(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]/g, '_');
}

export class ExpoSecureStoreService implements IStorageService {
  async get(key: string): Promise<string | null> {
    return SecureStore.getItemAsync(storable(key));
  }

  async set(key: string, value: string): Promise<void> {
    await SecureStore.setItemAsync(storable(key), value);
  }

  async remove(key: string): Promise<void> {
    await SecureStore.deleteItemAsync(storable(key));
  }

  async clear(): Promise<void> {
    await Promise.all(AUTH_KEYS.map((key) => SecureStore.deleteItemAsync(key)));
  }
}
