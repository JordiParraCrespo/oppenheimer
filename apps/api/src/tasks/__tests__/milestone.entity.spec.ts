import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { MilestoneEntity } from '../domain/milestone.entity';
import { userActor } from '../domain/plan-change.types';

const CREATED = new Date('2026-12-01T09:00:00Z');
const LATER = new Date('2026-12-07T09:00:00Z');

const create = () =>
  MilestoneEntity.createNew({
    organizationId: testId('org-1'),
    projectId: testId('project-1'),
    name: 'Beta',
    startDate: null,
    targetDate: '2026-12-20',
    createdByUserId: testId('user-1'),
    actor: userActor(testId('user-1')),
    now: CREATED,
  });

function milestone() {
  const made = create();
  made.clearChanges();
  return made;
}

/** What Plan logs of a milestone: a change nobody logged is missing from its history and from Stats. */
describe('MilestoneEntity', () => {
  it('logs that it was made, when it was', () => {
    expect(create().changesToLog).toEqual([
      expect.objectContaining({ kind: 'milestone_created', occurredAt: CREATED }),
    ]);
  });

  it('logs each part an edit changed, at the time of the edit, and no part it left as it was', () => {
    const edited = milestone();
    edited.edit(
      { name: ' Launch ', targetDate: '2027-01-10', projectId: testId('project-1') },
      LATER,
    );
    expect(edited.updatedAt).toEqual(LATER);
    expect(
      edited.changesToLog.map(({ kind, payload, occurredAt }) => ({ kind, payload, occurredAt })),
    ).toEqual([
      { kind: 'milestone_renamed', payload: { from: 'Beta', to: 'Launch' }, occurredAt: LATER },
      {
        kind: 'milestone_retargeted',
        payload: { from: '2026-12-20', to: '2027-01-10' },
        occurredAt: LATER,
      },
    ]);
  });

  it('logs a move to another project', () => {
    const moved = milestone();
    moved.edit({ projectId: testId('project-2') }, LATER);
    expect(moved.changesToLog.map((change) => [change.kind, change.payload])).toEqual([
      ['milestone_moved', { from: 'project-1', to: 'project-2' }],
    ]);
  });

  it('refuses a start after its target', () => {
    expect(() => milestone().edit({ startDate: '2026-12-21' }, LATER)).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
  });

  it('logs its deletion at the time it went', () => {
    const gone = milestone();
    gone.remove(LATER);
    expect(gone.changesToLog).toEqual([
      expect.objectContaining({ kind: 'milestone_deleted', occurredAt: LATER }),
    ]);
  });
});
