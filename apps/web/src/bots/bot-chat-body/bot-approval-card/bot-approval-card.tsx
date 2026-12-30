import { useBotPendingApproval } from '@oppenheimer/frontend-consumer/react';
import { useState } from 'react';
import type { ApprovalKeysFrom } from './hooks/use-approval-shortcuts';
import { PendingApproval } from './pending-approval';

/**
 * The Needs input card a bot waits on, over the composer (`PendingApproval`).
 * It goes the moment any tab decides it (the stream's `approval_resolved`),
 * and the bot reports back in the chat. The next one starts afresh, so a note
 * begun for one call is never sent with another, nor are the words still being
 * typed for it read as the next one's keys. It draws nothing while there
 * is no card, or while the card is being read: the chat is whole without it.
 */
export function BotApprovalCard({
  botId,
  name,
  keysFrom = 'page',
}: {
  botId: string;
  name: string;
  keysFrom?: ApprovalKeysFrom;
}) {
  const { data: approval, refetch } = useBotPendingApproval(botId);
  // The card whose refusal is being written; when another takes its place, the person is mid-sentence.
  const [notedId, setNotedId] = useState<string | null>(null);
  if (!approval) return null;
  const interrupted = notedId !== null && notedId !== approval.id;
  return (
    <PendingApproval
      key={approval.id}
      botId={botId}
      name={name}
      keysFrom={interrupted ? 'card' : keysFrom}
      approval={approval}
      onNoting={(noting) => setNotedId(noting ? approval.id : null)}
      onRefused={() => void refetch()}
    />
  );
}
