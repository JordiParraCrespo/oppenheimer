/**
 * The synchronous `Storage` calls the console's device-local state is kept
 * with. A read or a removal never throws; a write throws as the browser's does
 * when the store is full or refuses it (a persister drops its oldest entry and
 * tries again), and does nothing where there is no store at all.
 */
export interface SyncStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * `localStorage` or `sessionStorage`, or `undefined` where it is not usable:
 * outside a browser, in Safari's private mode (access throws), or in a
 * webview with storage off. Every call below degrades to nothing there.
 */
function area(name: 'localStorage' | 'sessionStorage'): Storage | undefined {
  try {
    return (globalThis as { [key: string]: unknown })[name] as Storage | undefined;
  } catch {
    return undefined;
  }
}

function syncStorage(name: 'localStorage' | 'sessionStorage'): SyncStorage {
  return {
    getItem: (key) => {
      try {
        return area(name)?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    setItem: (key, value) => {
      area(name)?.setItem(key, value);
    },
    removeItem: (key) => {
      try {
        area(name)?.removeItem(key);
      } catch {
        // A store that refuses even a removal has nothing of ours to remove.
      }
    },
  };
}

/**
 * The device's own `localStorage`, shared by every account signed in on it:
 * only for what is the device's rather than an account's (the theme painted
 * before anyone is known, the language, the account last switched to).
 * Anything an account did goes through {@link accountStorage}.
 */
export const deviceStorage: SyncStorage = syncStorage('localStorage');

/** This tab's `sessionStorage`: the tab's account, and the tab's own bookkeeping. */
export const tabStorage: SyncStorage = syncStorage('sessionStorage');

/** Every key `localStorage` holds now, read before any is moved. */
export function deviceStorageKeys(): string[] {
  try {
    const store = area('localStorage');
    if (!store) return [];
    const keys: string[] = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key !== null) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}

/** A write whose loss costs nothing but a remembered default: a full store is not this caller's failure. */
export function writeIfPossible(storage: SyncStorage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Kept in memory for this page only.
  }
}
