import type { BotSubagentRun } from '@oppenheimer/shared/schemas/bot';
import { firstLine } from '../../chat/first-line';
import type { BotToolStep } from '../bot-conversation.entity';

/**
 * Whether a finished call did what its name says. An answer without an error
 * is not yet a yes: a command a host refused, or one that is only on a card,
 * answers the bot like any other.
 */

/** Whether the call is only on a card, so it did nothing itself. */
export const wasAsked = (step: Pick<BotToolStep, 'outcome'>): boolean =>
  step.outcome?.kind === 'asked';

/** That the call failed, and why on one line when it is known; null when it did not. */
export function stepFailure(
  step: Pick<BotToolStep, 'isError' | 'output' | 'outcome'>,
): { reason: string | null } | null {
  if (step.isError) return { reason: firstLine(step.output) };
  return step.outcome?.kind === 'failed' ? { reason: step.outcome.reason } : null;
}

/** Whether a stored subagent ended without doing its task: it failed, was cancelled or ran out of time. */
export const botSubagentFailed = (run: Pick<BotSubagentRun, 'status'>): boolean =>
  run.status !== 'completed';
