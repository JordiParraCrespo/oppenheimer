import { SESSION_CHILD_MAX_DEPTH, SESSION_CHILD_MAX_RUNNING } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import {
  isAtChildDepthLimit,
  isAtRunningChildrenLimit,
  spawnParentRefusal,
} from '../domain/launch/session-spawn.policy';

/**
 * Who may start a child. A wrong answer hangs a session under one that is
 * closed or stopped, or lets a tree grow past what a host was promised.
 */
describe('a session asked to be a parent', () => {
  const STOPPED = new Date('2026-12-07T09:00:00Z');

  it.each([
    ['open', null, null],
    ['open', STOPPED, 'not-running'],
    ['starting', null, 'not-running'],
    ['failed', null, 'not-running'],
    ['resolved', null, 'resolved'],
    // Closed is said first: it never runs again, a stopped one may.
    ['resolved', STOPPED, 'resolved'],
  ] as const)('that is %s, stopped at %s, is refused as %s', (state, stoppedAt, refusal) => {
    expect(spawnParentRefusal({ state, stoppedAt })).toBe(refusal);
  });

  it('has a child until its own depth is the deepest there may be', () => {
    expect(isAtChildDepthLimit(SESSION_CHILD_MAX_DEPTH - 1)).toBe(false);
    expect(isAtChildDepthLimit(SESSION_CHILD_MAX_DEPTH)).toBe(true);
  });

  it('has room until as many run as may', () => {
    expect(isAtRunningChildrenLimit(SESSION_CHILD_MAX_RUNNING - 1)).toBe(false);
    expect(isAtRunningChildrenLimit(SESSION_CHILD_MAX_RUNNING)).toBe(true);
  });
});
