import type { IStorageService } from '@oppenheimer/frontend-core';
import * as SecureStore from 'expo-secure-store';

/** Secrets only. Preferences live in MMKV (`lib/storage/mmkv.ts`). */
const AUTH_KEYS = ['accessToken', 'refreshToken'] as const;

export interface ExpoSecureStoreOptions {
  /**
   * Keys every value under the account it belongs to (`deviceAccounts.scope()`
   * in the app), so what one account keeps on the phone never reaches another.
   * `''` leaves a key as it is.
   */
  scope?: () => string;
}

export class ExpoSecureStoreService implements IStorageService {
  constructor(private readonly options: ExpoSecureStoreOptions = {}) {}

  async get(key: string): Promise<string | null> {
    return SecureStore.getItemAsync(this.scoped(key));
  }

  async set(key: string, value: string): Promise<void> {
    await SecureStore.setItemAsync(this.scoped(key), value);
  }

  async remove(key: string): Promise<void> {
    await SecureStore.deleteItemAsync(this.scoped(key));
  }

  async clear(): Promise<void> {
    await Promise.all(AUTH_KEYS.map((key) => SecureStore.deleteItemAsync(this.scoped(key))));
  }

  private scoped(key: string): string {
    const scope = this.options.scope?.() ?? '';
    return scope ? `${scope}.${key}` : key;
  }
}
