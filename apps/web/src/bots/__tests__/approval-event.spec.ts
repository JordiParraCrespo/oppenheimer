import { type BotMessageEntity } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { approvalLineKey } from '../lib/approval-event';

/** How the chat reads an approved call's two lines: the yes while it runs, then how it went. */

const since = new Date('2026-11-02T10:00:00Z');
const approval = (turnId: string, stage?: 'started' | 'finished', outcome = 'approved') =>
  ({
    id: `${turnId}-line`,
    turnId,
    role: 'event',
    createdAt: since,
    event: {
      kind: 'approval',
      outcome,
      tool: 'archive_mail',
      summary: 'Archive 25 threads',
      sessionId: null,
      approvalId: 'a1',
      ...(stage && { stage }),
    },
  }) as BotMessageEntity;

describe('approvalLineKey', () => {
  it('reads the yes and the no as decided, and the report as how the call went', () => {
    const line = (stage?: 'started' | 'finished', outcome = 'approved') => {
      const { event } = approval('t', stage, outcome);
      if (event?.kind !== 'approval') throw new Error('not an approval');
      return approvalLineKey(event);
    };
    expect(line('started')).toBe('approved');
    expect(line(undefined, 'denied')).toBe('denied');
    expect(line('finished')).toBe('finished');
    expect(line('finished', 'failed')).toBe('finishedFailed');
  });
});
