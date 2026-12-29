import type { SessionDotTone } from '@oppenheimer/frontend-consumer';

/** The colour of each tone of a session's dot (`sessionDotOf`), in a row and in the title. */
export const SESSION_DOT: Record<SessionDotTone, string> = {
  pending: 'bg-ink-400',
  waiting: 'bg-status-paused',
  running: 'bg-status-active',
  ready: 'bg-status-active',
  failed: 'bg-destructive',
  idle: 'bg-ink-400',
  done: 'bg-ink-400',
};
