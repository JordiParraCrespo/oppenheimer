import { accountStorage } from '@oppenheimer/frontend-core';

/**
 * Which of the Inbox's items the reader has opened, kept on this device, so
 * the list marks the rest unread as a mail client does. Keyed by the item's
 * occurrence, so a new wait on the same session comes back unread. A
 * convenience of this browser: storage switched off or cleared reads
 * everything as unread, nothing more. Kept outside React so the list and
 * the reading pane read one store.
 */
const STORAGE_KEY = 'oppenheimer.inbox.read';

/** The most recent keys kept; an occurrence older than these has long left the Inbox. */
const KEPT = 500;

function load(): readonly string[] {
  try {
    const stored: unknown = JSON.parse(accountStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((key) => typeof key === 'string') : [];
  } catch {
    // Storage switched off, or something from an older shape: nothing read yet.
    return [];
  }
}

/**
 * Held per account, by the key as stored: a tab that switches account reads
 * the next account's marks, and a mark made then is written over them, never
 * over the previous account's.
 */
const reads = new Map<string | null, ReadonlySet<string>>();
const listeners = new Set<() => void>();

function current(): ReadonlySet<string> {
  const at = accountStorage.keyOf(STORAGE_KEY);
  let read = reads.get(at);
  if (!read) {
    read = new Set(load());
    reads.set(at, read);
  }
  return read;
}

export const inboxRead = {
  get: current,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  mark(key: string) {
    const keys = current();
    if (keys.has(key)) return;
    const read = new Set([...keys, key].slice(-KEPT));
    reads.set(accountStorage.keyOf(STORAGE_KEY), read);
    try {
      accountStorage.setItem(STORAGE_KEY, JSON.stringify([...read]));
    } catch {
      // Private browsing or a full quota: it stays read until the page reloads.
    }
    for (const listener of listeners) listener();
  },
};
