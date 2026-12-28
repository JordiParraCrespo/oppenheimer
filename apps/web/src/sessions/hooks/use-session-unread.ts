import { useOncePer } from '@oppenheimer/frontend-core/react';
import { useSyncExternalStore } from 'react';
import { sessionUnread } from '../lib/session-unread';

/** One row's unread mark, and the mark; re-renders when it changes, whoever wrote it. */
export function useSessionUnread(id: string) {
  const unread = useSyncExternalStore(sessionUnread.subscribe, () => sessionUnread.has(id));
  return { unread, setUnread: (next: boolean) => sessionUnread.set(id, next) };
}

/**
 * Opening a session takes its unread mark off, from wherever it was opened
 * (the sidebar, the inbox, a task, a link). Keyed on the session alone: one
 * marked while it is open keeps the mark until the reader comes back to it.
 */
export function useClearUnreadOnOpen(sessionId: string, enabled = true): void {
  // Syncs the device's unread marks (localStorage) with the session on screen.
  useOncePer(enabled ? sessionId : null, () => sessionUnread.set(sessionId, false));
}

/** Whether every one of `ids` carries the unread mark: what the selection's Mark as read/unread reads. */
export function useAllUnread(ids: readonly string[]): boolean {
  return useSyncExternalStore(
    sessionUnread.subscribe,
    () => ids.length > 0 && ids.every((id) => sessionUnread.has(id)),
  );
}
