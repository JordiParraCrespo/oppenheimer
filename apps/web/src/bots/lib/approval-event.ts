import type { BotApprovalEvent } from '@oppenheimer/shared/schemas/bot';

/**
 * How the chat draws an approval, in one place. An approved call has two
 * lines: the yes, which opens the turn where the bot says it is on it
 * (`started`), and how it went, which opens the turn that reports it
 * (`finished`).
 */

/**
 * Which line an approval's event reads as, under `bots.chat.event`: the yes
 * or the no; over the turn that reports an approved call, how it went
 * ("Done: …", "It failed: …").
 */
export function approvalLineKey(event: BotApprovalEvent) {
  if (event.stage !== 'finished') return event.outcome;
  return event.outcome === 'failed' ? 'finishedFailed' : 'finished';
}
