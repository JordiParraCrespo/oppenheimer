import type {
  BotPullRequestEvent,
  BotSessionEvent,
  BotSessionEventState,
  BotTaskEvent,
  PullRequestWakeEvent,
} from '@oppenheimer/shared';
import { eventNote } from '../messages/bot-history.policy';
import { promptText } from '../tools/bot-prompt-text.policy';
import { failedWakeAsk } from './bot-recovery.policy';

/**
 * What a turn is asked when news of the bot's work opened it: a session, a pull
 * request, a task, or an ask on GitHub. The prompt of every turn is written here,
 * in the module that runs turns; what wakes a bot, and the wake's own words, are
 * `modules/work`. Pure.
 */

/**
 * How a bot answers a session it unblocks, said once for every place that
 * asks it to (the needs-input wake, `answer_session`). What escalates is
 * `answerNeedsPerson`'s; this only tells the bot.
 */
export const SESSION_UNBLOCK_RULE = promptText('sessions/tools.unblock-rule');

/** What the turn a wake opens is asked to do, by what the event says. */
const WAKE_ASKS: Readonly<Record<BotSessionEventState, string>> = {
  requires_action: promptText('sessions/wake.ask-requires-action', {
    unblockRule: SESSION_UNBLOCK_RULE,
  }),
  completed: promptText('sessions/wake.ask-completed'),
  failed: failedWakeAsk(),
  cancelled: promptText('sessions/wake.ask-cancelled'),
  expired: promptText('sessions/wake.ask-expired'),
  matched: promptText('sessions/wake.ask-matched'),
  notice: promptText('sessions/wake.ask-notice'),
  progress: promptText('sessions/wake.ask-progress'),
  stalled: promptText('sessions/wake.ask-stalled'),
};

/**
 * What a turn opened by a wake is asked: the wake as Oppenheimer's note,
 * then what to do about it. The session's words never authorise anything.
 */
export function sessionWakePrompt(event: BotSessionEvent, content: string): string {
  return `${eventNote(content)}

${WAKE_ASKS[event.state]}

${promptText('sessions/wake.closing')}`;
}

/** What the turn a pull request's wake opens is asked, by what happened. */
const PULL_REQUEST_ASKS: Readonly<Record<PullRequestWakeEvent, string>> = {
  check_failed: promptText('github/wake-pull-request.ask-check-failed'),
  check_passed: promptText('github/wake-pull-request.ask-check-passed'),
  review: promptText('github/wake-pull-request.ask-review'),
  comment: promptText('github/wake-pull-request.ask-comment'),
  pr_merged: promptText('github/wake-pull-request.ask-merged'),
};

/**
 * What a turn opened by a pull request's wake is asked: the wake as
 * Oppenheimer's note, then what to do about it.
 */
export function pullRequestWakePrompt(event: BotPullRequestEvent, content: string): string {
  return `${eventNote(content)}

${PULL_REQUEST_ASKS[event.event]}

${promptText('github/wake-pull-request.closing')}`;
}

/** What a turn an ask on GitHub opened is asked: the ask, as Oppenheimer's note. */
export function githubAskPrompt(content: string): string {
  return eventNote(content);
}

/**
 * What a turn opened by a task's wake is asked: the wake as Oppenheimer's
 * note, then what to do about it.
 */
export function taskWakePrompt(_event: BotTaskEvent, content: string): string {
  return `${eventNote(content)}

${promptText('plan/wake-task.ask')}`;
}
