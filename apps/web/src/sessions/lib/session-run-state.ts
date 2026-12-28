import {
  attentionFor,
  type SessionEntity,
  type SessionGroup,
} from '@oppenheimer/frontend-consumer';

type SessionDot = 'running' | 'idle' | 'failed' | 'pending' | 'completed';

/**
 * How a session's **group** reads as a dot. The sidebar shows the group
 * because it is organised by what needs you, not what a process is doing. A
 * session the host has not built yet is `idle` by group, but the artboard
 * draws it with a pulsing grey glyph: that is the **lifecycle**, and {@link
 * dotFor} combines the two. A delete its host has not carried out pulses the
 * same way, and one its host refused is red: both say so in the row's status
 * word, since the row is not what it was.
 */
const DOT: Record<SessionGroup, SessionDot> = {
  working: 'running',
  'waiting-on-you': 'failed',
  'ready-for-review': 'running',
  landing: 'pending',
  idle: 'idle',
  resolved: 'completed',
};

export function dotFor(session: SessionEntity): SessionDot {
  if (session.closeRefusal) return 'failed';
  return session.isProvisioning || session.isClosing ? 'pending' : DOT[session.state];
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
