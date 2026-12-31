import { useBotPendingApproval } from '@oppenheimer/frontend-consumer/react';
import type { ApprovalKeysFrom } from './hooks/use-approval-shortcuts';
import { useInterruptedNote } from './hooks/use-interrupted-note';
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
  const { interrupted, onNoting } = useInterruptedNote(approval?.id ?? null);
  if (!approval) return null;
  return (
    <PendingApproval
      key={approval.id}
      botId={botId}
      name={name}
      keysFrom={interrupted ? 'card' : keysFrom}
      approval={approval}
      onNoting={onNoting}
      onRefused={() => void refetch()}
    />
  );
}
