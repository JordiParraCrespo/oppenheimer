import type { SessionEntity, SessionGroup } from './session.entity';

/**
 * The word a session reads as ("Running", "Needs input"), under
 * `sessions.session.state`: beside the dot in the console's session header,
 * and in a row's line on the phone. The lifecycle speaks first —
 * a session still starting, one that failed to, one stopped or deleted is
 * that, whatever its group — and a live one reads its group.
 */
export type SessionStateWord =
  | 'starting'
  | 'failed'
  | 'stopped'
  | 'deleted'
  | 'deleting'
  | SessionGroup;

export function stateWordFor(session: SessionEntity): SessionStateWord {
  if (session.isClosing) return 'deleting';
  if (session.isProvisioning) return 'starting';
  if (session.lifecycle === 'failed') return 'failed';
  if (session.isResolved) return 'deleted';
  if (!session.isLive) return 'stopped';
  return session.state;
}

/**
 * What a session's dot says, wherever one is drawn: the console's session
 * header and the phone's rows. Each client gives a tone its own colour.
 */
export type SessionDotTone =
  | 'pending'
  | 'waiting'
  | 'running'
  | 'ready'
  | 'failed'
  | 'idle'
  | 'done';

/** The dot stands beside the word, so it is read off the word: the two never disagree. */
const DOT_OF_WORD: Record<SessionStateWord, SessionDotTone> = {
  starting: 'pending',
  deleting: 'pending',
  landing: 'pending',
  'waiting-on-you': 'waiting',
  working: 'running',
  'ready-for-review': 'ready',
  failed: 'failed',
  stopped: 'idle',
  idle: 'idle',
  deleted: 'done',
  resolved: 'done',
};

/** A session's dot; a delete its host refused is a failure whatever the session was doing. */
export function sessionDotOf(session: SessionEntity): SessionDotTone {
  return session.closeRefusal ? 'failed' : DOT_OF_WORD[stateWordFor(session)];
}
