import { useSyncExternalStore } from 'react';
import { type InboxMuteFailure, inboxMuteFailure } from '../lib/inbox-mute-failure';

/** The idle card's last mute that did not land, read from its store outside React. */
export function useInboxMuteFailure(): InboxMuteFailure | null {
  return useSyncExternalStore(inboxMuteFailure.subscribe, inboxMuteFailure.get);
}
