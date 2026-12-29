import { useOncePer } from '@oppenheimer/frontend-core/react';
import { setStoredMark, useAllStoredMarks, useStoredMark } from '@oppenheimer/frontend-web';

/**
 * The sessions the reader marked unread to come back to later, kept on this
 * device the way the pins are (`use-session-pins.ts`): their ids. A mark is
 * the reader's, not the session's, so the API never hears of it; opening the
 * session takes it off.
 */
const SESSION_UNREAD_KEY = 'oppenheimer.sidebar.unread';

export function setSessionUnread(id: string, unread: boolean): void {
  setStoredMark(SESSION_UNREAD_KEY, id, unread);
}

/** One row's unread mark, and the mark; re-renders when it changes, whoever wrote it. */
export function useSessionUnread(id: string) {
  const unread = useStoredMark(SESSION_UNREAD_KEY, id);
  return { unread, setUnread: (next: boolean) => setSessionUnread(id, next) };
}

/**
 * Opening a session takes its unread mark off, from wherever it was opened
 * (the sidebar, the inbox, a task, a link). Keyed on the session alone: one
 * marked while it is open keeps the mark until the reader comes back to it.
 */
export function useClearUnreadOnOpen(sessionId: string, enabled = true): void {
  // Syncs the device's unread marks (localStorage) with the session on screen.
  useOncePer(enabled ? sessionId : null, () => setSessionUnread(sessionId, false));
}

/** Whether every one of `ids` carries the unread mark: what the selection's Mark as read/unread reads. */
export function useAllUnread(ids: readonly string[]): boolean {
  return useAllStoredMarks(SESSION_UNREAD_KEY, ids);
}
