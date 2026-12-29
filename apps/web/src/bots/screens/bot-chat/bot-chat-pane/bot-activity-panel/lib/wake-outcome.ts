import { isJobFailure, type WakeOutcome } from '@oppenheimer/frontend-consumer';
import type { BotMessageEvent } from '@oppenheimer/shared/schemas/bot';

/** Whether what reached the bot is a failure: a session's, a check's or a job's. */
export function isWakeFailure(event: BotMessageEvent): boolean {
  return (
    (event.kind === 'session' && event.state === 'failed') ||
    (event.kind === 'pull_request' && event.event === 'check_failed') ||
    (event.kind === 'job' && isJobFailure(event))
  );
}

/** What came of it, in words. */
export const OUTCOME_KEYS = {
  waiting: 'bots.chat.panel.feed.outcome.waiting',
  working: 'bots.chat.panel.feed.outcome.working',
  told: 'bots.chat.panel.feed.outcome.told',
  quiet: 'bots.chat.panel.feed.outcome.quiet',
  failed: 'bots.chat.panel.feed.outcome.failed',
  stopped: 'bots.chat.panel.feed.outcome.stopped',
  noted: 'bots.chat.panel.feed.outcome.noted',
} as const satisfies Record<WakeOutcome, string>;
