import type { SessionId } from '@oppenheimer/shared';
import { causeOf } from '../../../../domain/messages/bot-step-cause.policy';
import {
  type BotStepOutcome,
  failedBecause,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';

/** What a stop or a close asked, and whether it is already done or waits on the host. */
export interface SessionActionOutcome {
  verb: SessionActionVerb;
  sessionId: SessionId;
  hints: readonly string[];
  /** Done here, with no host to wait for (the close of a cloud session, or of one whose host was removed). */
  doneHere: boolean;
}

export type SessionActionVerb = 'stop' | 'restart' | 'close';

/**
 * Each verb's answers, one per outcome. An offline host is told apart by
 * what it is owed. A stop is sent again when the host comes back, as a close
 * is, though the words here tell the bot it is not: changing them needs an eval.
 */
const SESSION_ACTION_ANSWERS: Readonly<
  Record<SessionActionVerb, Record<'done' | 'sent' | 'offline', (id: string) => string>>
> = {
  stop: {
    done: (id) => `Session ${id} is stopped.`,
    sent: (id) => promptText('sessions/tools.session-action-answers-stop-sent', { id }),
    offline: (id) => promptText('sessions/tools.session-action-answers-stop-offline', { id }),
  },
  restart: {
    done: (id) => `Session ${id} is restarted.`,
    sent: (id) => promptText('sessions/tools.session-action-answers-restart-sent', { id }),
    offline: (id) => promptText('sessions/tools.session-action-answers-restart-offline', { id }),
  },
  close: {
    done: (id) => `Session ${id} is closed.`,
    sent: (id) => promptText('sessions/tools.session-action-answers-close-sent', { id }),
    offline: (id) => promptText('sessions/tools.session-action-answers-close-offline', { id }),
  },
};

/** `stop_session`'s, `restart_session`'s and `close_session`'s answer: done, sent, or owed to an offline host. */
export function sessionActionAnswer(outcome: SessionActionOutcome): string {
  const answers = SESSION_ACTION_ANSWERS[outcome.verb];
  if (outcome.doneHere) return answers.done(outcome.sessionId);
  const isOffline = outcome.hints.includes('host_offline');
  return isOffline ? answers.offline(outcome.sessionId) : answers.sent(outcome.sessionId);
}

/**
 * A restart its host never heard, for the person's chat. It is not sent again,
 * except for a session its host had not started yet: that start is still owed.
 * So are a stop and a close.
 */
export const sessionActionFailure = ({
  verb,
  hints,
  startOwed,
}: Pick<SessionActionOutcome, 'verb' | 'hints'> & {
  startOwed: boolean;
}): BotStepOutcome | null =>
  verb === 'restart' && hints.includes('host_offline') && !startOwed
    ? failedBecause(causeOf('sessionHostOffline'))
    : null;
