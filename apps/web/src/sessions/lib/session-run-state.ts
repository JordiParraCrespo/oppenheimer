import {
  attentionFor,
  type SessionDotTone,
  type SessionEntity,
  sessionDotOf,
} from '@oppenheimer/frontend-consumer';

type SessionDot = 'running' | 'idle' | 'failed' | 'pending' | 'completed';

/**
 * The console's colour for each tone of a session's dot (`sessionDotOf`): a
 * session waiting on the reader is red in its header, and one ready for
 * review is green like one at work.
 */
const DOT: Record<SessionDotTone, SessionDot> = {
  pending: 'pending',
  waiting: 'failed',
  running: 'running',
  ready: 'running',
  failed: 'failed',
  idle: 'idle',
  done: 'completed',
};

export function dotFor(session: SessionEntity): SessionDot {
  return DOT[sessionDotOf(session)];
}

/**
 * The sidebar row's glyph: grey, but for what the row is going through (a
 * session still building or being deleted pulses, a refused delete is red).
 * What the session needs from the reader is the row's dot ({@link attentionFor}),
 * and work in flight is its name's shimmer, so the glyph carries neither.
 */
export function rowGlyphFor(session: SessionEntity): 'idle' | 'pending' | 'failed' {
  if (session.closeRefusal) return 'failed';
  return session.isProvisioning || session.isClosing ? 'pending' : 'idle';
}

/**
 * The row's dot, all told: what the session needs from the reader wins, then
 * the reader's own unread mark.
 */
export function rowAttentionFor(
  session: SessionEntity,
  unread: boolean,
): 'needs-you' | 'done' | 'unread' | undefined {
  return attentionFor(session) ?? (unread ? 'unread' : undefined);
}
