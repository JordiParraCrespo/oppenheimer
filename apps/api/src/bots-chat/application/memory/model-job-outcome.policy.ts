import { BotCompletionError } from '@oppenheimer/backend-agents';
import { LlmRateLimitError } from '@oppenheimer/backend-llm';
import {
  type SummaryOutcome,
  type SummaryRefusal,
  summaryOutcome,
} from '../../domain/memory/bot-summary.policy';
import { isFinalRefusal } from '../../domain/turns/bot-provider-hold.policy';

/** What a fold that threw comes to. One refused for itself is still tried again and reported. */
export function foldJobOutcome(error: unknown, now: Date): SummaryOutcome {
  return summaryOutcome(refusalOf(error), now);
}

/** What a job of the `bot-dreams` queue that threw comes to: no final refusal is asked again. */
export function dreamJobOutcome(error: unknown, now: Date): SummaryOutcome {
  return summaryOutcome(refusalOf(error), now, isFinalRefusal);
}

/** What a completion's rejection says about why, in the terms `summaryOutcome` reads. */
function refusalOf(error: unknown): SummaryRefusal | null {
  if (error instanceof LlmRateLimitError) return { failure: 'rate_limit', resetAt: error.resetAt };
  if (error instanceof BotCompletionError) return { failure: error.failure };
  return null;
}
