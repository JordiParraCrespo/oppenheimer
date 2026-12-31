import { describe, expect, it } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { SESSION_EVENT_KINDS } from '../../domain/session-state.policy';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import { SessionTurnMapper } from '../session-turn.mapper';

describe('SessionTurnMapper.toRecordset', () => {
  // What breaks this: a prompt cut in the middle of an emoji, whose half `jsonb`
  // refuses, and with it every write of the append.
  it('replaces half an emoji, and keeps the rest of the turn', () => {
    const session = WorkSessionEntity.request({
      organizationId: testId('org-1'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'calm-heron-2b8c1d',
      agent: 'claude-code',
    });
    session.recordEvents([
      {
        seq: 1,
        kind: SESSION_EVENT_KINDS.PROMPT_SENT,
        payload: { text: 'Ship it \ud83d' },
        occurredAt: new Date('2026-12-30T10:00:00Z'),
      },
    ]);

    const [turn] = JSON.parse(SessionTurnMapper.toRecordset(session, session.takeChangedTurns()));

    expect(turn).toMatchObject({ sessionId: session.id, organizationId: 'org-1' });
    expect(turn.prompt).toMatch(/^Ship it /);
    expect(turn.prompt.isWellFormed()).toBe(true);
  });
});
