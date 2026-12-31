import type { BotSubagentRun } from '@oppenheimer/shared/schemas/bot';
import type { BotStepCause } from '@oppenheimer/shared/schemas/bot-step-cause';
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

/** Why a call failed: the API's words on one line, and the same as a code when it has one. */
export interface StepFailure {
  reason: string | null;
  cause?: BotStepCause;
}

/** That the call failed, and why on one line when it is known; null when it did not. */
export function stepFailure(
  step: Pick<BotToolStep, 'isError' | 'output' | 'outcome'>,
): StepFailure | null {
  if (step.isError) return { reason: firstLine(step.output), cause: step.outcome?.cause };
  return step.outcome?.kind === 'failed' ? step.outcome : null;
}

/** Why a subagent did not do its task; null when it did. */
export const botSubagentFailure = (run: BotSubagentRun): StepFailure | null =>
  botSubagentFailed(run) ? { reason: firstLine(run.result), cause: run.cause } : null;

/** Whether a subagent that has ended did not do its task: it failed, was cancelled or ran out of time. */
export const botSubagentFailed = (run: Pick<BotSubagentRun, 'status'>): boolean =>
  run.status !== 'completed';
