import { describe, expect, it } from 'vitest';
import { groupScanOf, SESSION_GROUP_PHRASES } from '../domain/sessions/bot-session-group.policy';

/**
 * The groups `sessions_list` files a session under. What breaks it: a bot
 * told a session is idle that the person's sidebar says waits on them, or a
 * group read as if a stored state held it.
 */

describe('a session’s group', () => {
  it('names every group as the person’s sidebar means it', () => {
    expect(SESSION_GROUP_PHRASES).toEqual({
      working: 'the agent is at work',
      'waiting-on-you': 'needs a person: it failed, is blocked on a question, or is stuck starting',
      'ready-for-review': 'finished, with a report nobody has read yet',
      landing: 'its pull request is open and approved, not yet merged',
      idle: 'at its prompt, nothing new to read',
      resolved: 'closed',
    });
  });

  it('scans for a group that is derived, and filters on the one that is stored', () => {
    expect(groupScanOf(undefined, 200)).toBeNull();
    expect(groupScanOf('resolved', 200)).toEqual({ state: 'resolved' });
    expect(groupScanOf('idle', 200)).toEqual({ scan: 200, group: 'idle' });
  });
});
