import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';

/** What a stop or a close asked, and whether it is already done or waits on the host. */
export interface SessionActionOutcome {
  verb: SessionActionVerb;
  sessionId: string;
  hints: readonly string[];
  /** Done here, with no host to wait for (a cloud session's close). */
  doneHere: boolean;
}

export type SessionActionVerb = 'stop' | 'restart' | 'close';

/**
 * Each verb's answers, one per outcome. An offline host is told apart by
 * what it is owed: a close is kept and sent again when the host comes back,
 * a stop is not, so the bot is told to try again rather than promised a stop
 * that never comes.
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
  const kind = outcome.doneHere
    ? 'done'
    : outcome.hints.includes('host_offline')
      ? 'offline'
      : 'sent';
  return answers[kind](outcome.sessionId);
}
