import { type ChatTurnBlock, newestTurn, retryContent } from '@oppenheimer/frontend-consumer';
import { useSendBotMessage } from '@oppenheimer/frontend-consumer/react';

/**
 * Retry on the newest turn, once it has ended: your last message, sent again.
 * Read on every turn, drawn or not: a run hidden after yours takes it away.
 */
export function useRetryLast(botId: string, turns: readonly ChatTurnBlock[]) {
  const send = useSendBotMessage();
  const again = retryContent(turns);
  const newest = newestTurn(turns)?.turnId;

  return {
    /** What Retry does on a turn; undefined on the ones that offer none. */
    retryOf: (turnId: string) =>
      again !== null && turnId === newest
        ? () => send.mutate({ id: botId, content: again })
        : undefined,
    pending: send.isPending,
    error: send.error,
    reset: () => send.reset(),
  };
}
