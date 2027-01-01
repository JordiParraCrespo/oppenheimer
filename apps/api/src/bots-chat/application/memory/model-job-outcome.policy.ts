import { BotCompletionError } from '@oppenheimer/backend-agents';
import { LlmRateLimitError } from '@oppenheimer/backend-llm';
import {
  type SummaryOutcome,
  type SummaryRefusal,
  summaryOutcome,
} from '../../domain/memory/bot-summary.policy';

/**
 * What a job that asked the bot's model and threw comes to (`summaryOutcome`):
 * the one answer for the `bot-summaries` and the `bot-dreams` workers.
 */
export function modelJobOutcome(error: unknown, now: Date): SummaryOutcome {
  return summaryOutcome(refusalOf(error), now);
}

/** What a completion's rejection says about why, in the terms `summaryOutcome` reads. */
function refusalOf(error: unknown): SummaryRefusal | null {
  if (error instanceof LlmRateLimitError) return { failure: 'rate_limit', resetAt: error.resetAt };
  if (error instanceof BotCompletionError) return { failure: error.failure };
  return null;
}
