import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { WorkSessionEntity } from '../domain/work-session.entity';
import { WorkSessionEventEntity } from '../domain/work-session-event.entity';
import { WorkSessionEventResponseMapper } from '../dtos/work-session-event-response.mapper';

const HAPPENED = new Date('2026-12-07T09:00:00Z');
const TAKEN = new Date('2026-12-07T09:00:05Z');

const interacted = (recordedAt?: Date) =>
  WorkSessionEventEntity.createNew({
    sessionId: testId('session-1'),
    seq: 1,
    idempotencyKey: 'key-1',
    source: 'api',
    kind: 'session.interacted',
    payload: { source: 'terminal' },
    occurredAt: HAPPENED,
    ...(recordedAt ? { recordedAt } : {}),
  });

/** The two times of a log entry: when it happened, and when the database took it. */
describe('a session log entry', () => {
  it('keeps when it happened apart from when it was taken, which stands in for none', () => {
    expect(interacted(TAKEN)).toMatchObject({ occurredAt: HAPPENED, recordedAt: TAKEN });
    expect(interacted()).toMatchObject({ occurredAt: HAPPENED, recordedAt: HAPPENED });
  });

  // What breaks this: the session's last change read off the runner's clock, or not moved at all.
  it('changes its session when it was taken, not when it happened', () => {
    const work = WorkSessionEntity.request({
      organizationId: testId('org-1'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'bold-otter-3f9a7k',
      agent: 'claude-code',
    });
    work.recordEvents([interacted(TAKEN)]);
    expect(work.updatedAt).toEqual(TAKEN);
    work.recordEvents([{ seq: 2, kind: 'session.interacted', payload: {}, occurredAt: HAPPENED }]);
    expect(work.updatedAt).toEqual(TAKEN);
  });
});

describe('a page of the log', () => {
  it('is its entries in order, and the seq to ask after next', () => {
    const event = interacted(TAKEN);
    expect(
      WorkSessionEventResponseMapper.toPageResponse({ events: [event], nextSeq: 2 }),
    ).toStrictEqual({ data: [WorkSessionEventResponseMapper.toResponse(event)], nextSeq: 2 });
  });
});
