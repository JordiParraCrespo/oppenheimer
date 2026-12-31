import {
  SESSION_CHILD_MAX_DEPTH,
  SESSION_CHILD_MAX_RUNNING,
  type SessionState,
} from '@oppenheimer/shared';

/** Why a session may not be a parent now: closed for good, or not running. */
export type SpawnParentRefusal = 'resolved' | 'not-running';

/** Only an open session that is running starts children; null when this one may. */
export function spawnParentRefusal(parent: {
  state: SessionState;
  stoppedAt: Date | null;
}): SpawnParentRefusal | null {
  if (parent.state === 'resolved') return 'resolved';
  return parent.state === 'open' && parent.stoppedAt === null ? null : 'not-running';
}

/** Whether a session this deep in its tree, the root being 1, is the last that may be there. */
export function isAtChildDepthLimit(depth: number): boolean {
  return depth >= SESSION_CHILD_MAX_DEPTH;
}

/** Whether a parent with this many children running has no room for one more. */
export function isAtRunningChildrenLimit(running: number): boolean {
  return running >= SESSION_CHILD_MAX_RUNNING;
}
