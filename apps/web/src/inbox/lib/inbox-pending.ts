import type { InboxItem } from '@oppenheimer/frontend-consumer';

/**
 * Whether the item's source still waits on the reader's answer: a session
 * whose agent is blocked (open, not failed or still starting) and a bot
 * stopped on an approval. Done puts these away like any other item, and only
 * from the Inbox: the agent keeps waiting, so the deck and the toast after
 * Done say so. `'session'` or `'approval'` names who waits; null, nobody.
 */
export function waitsOnAnswer(item: InboxItem): 'session' | 'approval' | null {
  if (item.kind === 'approval') return 'approval';
  if (item.kind === 'session' && item.session.lifecycle === 'open') return 'session';
  return null;
}
