import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { useSubscription } from '@oppenheimer/frontend-core/react';
import { inboxHeld } from '../../../../../../lib/inbox-held';

/**
 * Holds the deck on `item` while `holding` (an open Reply here), and lets go
 * when it closes or the card leaves the deck. Keyed by the item itself, so
 * what is held (`inboxHeld`, which the listing reads) is the item as last read.
 */
export function useInboxHold(item: InboxItem, holding: boolean): void {
  useSubscription(holding ? item : null, () => {
    inboxHeld.hold(item);
    return () => inboxHeld.release(item.key);
  });
}
