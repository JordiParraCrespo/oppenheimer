import { describe, expect, it } from 'vitest';
import type { SessionGroup } from '../session.entity';
import { SessionEntity } from '../session.entity';
import { attentionFor } from '../session-needs';

/**
 * Which session asks for the reader: one that waits on them or is ready for
 * review. What breaks this: a working session drawn as one that waits.
 */
function session(state: SessionGroup) {
  return new SessionEntity({
    id: 's-1',
    organizationId: 'org-1',
    projectId: 'p-1',
    hostId: 'h-1',
    name: 'Fix the list',
    slug: 'bold-otter',
    agent: 'claude-code',
    launch: { model: null, permission: null, effort: null },
    state,
    lifecycle: 'open',
    cwdCheckoutId: null,
    checkouts: [],
    stoppedAt: null,
    hints: [],
    createdAt: new Date('2026-10-01T00:00:00Z'),
    place: 'worktree',
    folderPath: null,
    agentReport: null,
  });
}

describe('attentionFor', () => {
  it('is amber while the session waits on the reader, blue once it is ready for review', () => {
    expect(attentionFor(session('waiting-on-you'))).toBe('needs-you');
    expect(attentionFor(session('ready-for-review'))).toBe('done');
  });

  it('is absent while the agent works and when nothing waits', () => {
    for (const state of ['working', 'idle', 'landing', 'resolved'] as const) {
      expect(attentionFor(session(state))).toBeUndefined();
    }
  });
});
