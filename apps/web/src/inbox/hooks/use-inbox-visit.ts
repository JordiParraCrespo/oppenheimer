import { useOnUnmount, useSubscription } from '@oppenheimer/frontend-core/react';
import { useSyncExternalStore } from 'react';
import { type InboxVisit, inboxVisit } from '../lib/inbox-visit';

/** This visit's Later order and done keys; the list and the pane read the same one. */
export function useInboxVisit(): InboxVisit {
  return useSyncExternalStore(inboxVisit.subscribe, inboxVisit.get, inboxVisit.get);
}

/**
 * Forgets the visit when the reader leaves the Inbox (Show done lasts until
 * you leave).
 */
export function useForgetVisitOnLeave(): void {
  useOnUnmount(inboxVisit.clear);
}

/**
 * Tells the visit which item follows the one in hand (`key`), so the deck
 * goes on to it once that one leaves, however it leaves. A subscription, not
 * a `useOncePer`: Strict Mode's remount clears the visit
 * (`useForgetVisitOnLeave`), and it has to be told again.
 */
export function useFollowNext(key: string | null, next: string | null): void {
  useSubscription(key && `${key} ${next}`, () => {
    if (key) inboxVisit.follow(key, next);
  });
}
