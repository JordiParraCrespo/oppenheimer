import type { IStorageService } from '../core/storage.service';
import { tabAccountId } from './active-account.state';
import {
  deviceStorage,
  deviceStorageKeys,
  type SyncStorage,
  writeIfPossible,
} from './browser-storage';

/** The device-wide marker that the storage from before accounts has been handed to one. */
const LEGACY_ADOPTED_KEY = 'oppenheimer:storage.adopted';

/** The account a hand-over of the state from before accounts began for. */
const LEGACY_OWNER_KEY = 'oppenheimer:storage.owner';

/** What every console key was named before accounts: `oppenheimer.<what>`. */
const LEGACY_PREFIX = 'oppenheimer.';

function scoped(key: string, account: string | null = tabAccountId()): string | null {
  return account ? `${account}:${key}` : null;
}

export interface AccountStorage extends SyncStorage {
  /**
   * The key a `storage` event names for `key`, so a listener can tell its own
   * key from another account's: `event.key === accountStorage.keyOf(KEY)`.
   */
  keyOf(key: string): string | null;
  /**
   * This storage held to the account the tab is on now, for work that ends
   * later (a send, an upload): a switch meanwhile does not move it.
   */
  bound(): Omit<AccountStorage, 'bound'>;
}

function storageOf(account: () => string | null): Omit<AccountStorage, 'bound'> {
  return {
    getItem: (key) => {
      const at = scoped(key, account());
      return at ? deviceStorage.getItem(at) : null;
    },
    setItem: (key, value) => {
      const at = scoped(key, account());
      if (at) deviceStorage.setItem(at, value);
    },
    removeItem: (key) => {
      const at = scoped(key, account());
      if (at) deviceStorage.removeItem(at);
    },
    keyOf: (key) => scoped(key, account()),
  };
}

/**
 * The device-local state of the tab's account: every key is stored as
 * `<user id>:<key>`, so callers keep the keys they always used and no account
 * reads another's drafts, marks, orders or folds. With no account known yet
 * it reads nothing and keeps nothing.
 *
 * The one way the console reaches `localStorage` for an account's state; a
 * lint rule refuses the browser's own outside this module.
 */
export const accountStorage: AccountStorage = {
  ...storageOf(tabAccountId),
  bound: () => {
    const account = tabAccountId();
    return storageOf(() => account);
  },
};

/**
 * The platform's storage (`localStorage` on web, the secure store on a
 * phone) seen through the tab's account: the {@link IStorageService} the
 * container binds, so a service keeps its keys and gets them scoped.
 */
export class AccountScopedStorageService implements IStorageService {
  constructor(private readonly platform: IStorageService) {}

  async get(key: string): Promise<string | null> {
    const at = scoped(key);
    return at ? this.platform.get(at) : null;
  }

  async set(key: string, value: string): Promise<void> {
    const at = scoped(key);
    if (at) await this.platform.set(at, value);
  }

  async remove(key: string): Promise<void> {
    const at = scoped(key);
    if (at) await this.platform.remove(at);
  }

  /** Clearing is the device's: one account never wipes another's keys. */
  async clear(): Promise<void> {}
}

/**
 * Hands the state kept before accounts existed (`oppenheimer.<what>`, with no
 * account in front) to the device's first account, once: the person who has
 * used this browser all along is that account, so their drafts, marks and
 * layout stay theirs and no account added later inherits them.
 */
export function adoptLegacyStorage(firstAccountId: string): void {
  if (deviceStorage.getItem(LEGACY_ADOPTED_KEY)) return;
  // The account the hand-over began for owns all of it: one that could not
  // finish (a full store) goes on for that account on a later start, even if
  // another account is the device's default by then.
  const accountId = deviceStorage.getItem(LEGACY_OWNER_KEY) ?? firstAccountId;
  writeIfPossible(deviceStorage, LEGACY_OWNER_KEY, accountId);
  let complete = true;
  for (const key of deviceStorageKeys()) {
    if (!key.startsWith(LEGACY_PREFIX)) continue;
    const value = deviceStorage.getItem(key);
    const at = scoped(key, accountId);
    if (value === null || at === null) continue;
    // The original goes only once its copy is in place: a store too full for
    // the copy (its key is longer) keeps the original for the next start.
    if (deviceStorage.getItem(at) === null && !copied(at, value)) {
      complete = false;
      continue;
    }
    deviceStorage.removeItem(key);
  }
  if (complete) writeIfPossible(deviceStorage, LEGACY_ADOPTED_KEY, accountId);
}

function copied(key: string, value: string): boolean {
  try {
    deviceStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
