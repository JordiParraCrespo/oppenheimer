import { afterTaskIdFor, cardView, dueDayLabel, filingOf } from '@oppenheimer/frontend-consumer';
import { taskEntity } from '@oppenheimer/frontend-consumer/testing';
import type { TaskPriority, TaskStatus } from '@oppenheimer/shared/schemas/task';
import { describe, expect, it } from 'vitest';
import { boardSearchSchema } from '../lib/board-search';

function task(
  id: string,
  overrides: Partial<{
    status: TaskStatus;
    rank: string;
    projectId: string;
    milestoneId: string | null;
    dueDate: string | null;
    dueTime: string | null;
    completedAt: Date | null;
    priority: TaskPriority | null;
  }> = {},
) {
  return taskEntity({
    id,
    projectId: overrides.projectId ?? 'p-1',
    milestoneId: overrides.milestoneId ?? null,
    status: overrides.status ?? 'todo',
    rank: overrides.rank ?? id,
    title: `Task ${id}`,
    dueDate: overrides.dueDate ?? null,
    dueTime: overrides.dueTime ?? null,
    completedAt:
      overrides.completedAt !== undefined
        ? overrides.completedAt
        : overrides.status === 'done'
          ? new Date('2026-10-01T00:00:00Z')
          : null,
    createdAt: new Date('2026-10-01T00:00:00Z'),
    updatedAt: new Date('2026-10-01T00:00:00Z'),
    priority: overrides.priority ?? null,
  });
}

describe('the board', () => {
  it('drops a card after the one above it, or first, so it lands where the reader let go', () => {
    const column = [task('a'), task('b')];
    expect(afterTaskIdFor(column, 0)).toBeNull();
    expect(afterTaskIdFor(column, 2)).toBe('b');
  });
});

describe('a card', () => {
  const context = {
    filter: {},
    today: '2026-10-05',
    projectName: () => 'Mobile',
    milestoneName: () => 'Ship 2.0',
    dayLabel: (iso: string) =>
      dueDayLabel(
        iso,
        '2026-10-05',
        { today: 'Today', tomorrow: 'Tomorrow', yesterday: 'Yesterday' },
        (day) => day,
      ),
  };

  it('says when it is due, and how soon', () => {
    const view = cardView(
      task('1', { dueDate: '2026-10-06', dueTime: '09:00', milestoneId: 'g' }),
      context,
    );
    expect(view).toMatchObject({
      due: 'Tomorrow · 09:00',
      dueTone: 'soon',
      projectName: 'Mobile',
      milestoneName: 'Ship 2.0',
    });
    expect(cardView(task('2', { dueDate: '2026-10-01' }), context).dueTone).toBe('overdue');
    expect(cardView(task('3', { dueDate: '2026-10-20' }), context)).toMatchObject({
      due: '2026-10-20',
      dueTone: 'default',
    });
  });

  it('drops the due date once done, and the project and milestone the board is filtered to', () => {
    expect(cardView(task('1', { status: 'done', dueDate: '2026-10-01' }), context).due).toBeNull();
    const filtered = cardView(task('2', { milestoneId: 'g' }), {
      ...context,
      filter: { projectIds: ['p-1'], milestoneId: 'g' },
    });
    expect(filtered).toMatchObject({ projectName: null, milestoneName: null });
  });

  it('shows an open task’s priority and drops it once done', () => {
    expect(cardView(task('1', { priority: 'urgent' }), context).priority).toBe('urgent');
    expect(cardView(task('2'), context).priority).toBeNull();
    expect(cardView(task('3', { status: 'done', priority: 'high' }), context).priority).toBeNull();
  });

  it('keeps the project on the card while several are picked', () => {
    const view = cardView(task('3'), { ...context, filter: { projectIds: ['p-1', 'p-2'] } });
    expect(view.projectName).toBe('Mobile');
  });
});

describe('boardSearchSchema', () => {
  it('reads an empty value as absent, so a bare /plan is All projects', () => {
    expect(boardSearchSchema.parse({ project: '', task: 'new', stray: 'x' })).toEqual({
      project: undefined,
      milestone: undefined,
      task: 'new',
      start: undefined,
    });
  });
});

describe('filingOf', () => {
  const milestones = [{ id: 'm-1', projectId: 'p-2' }];

  it("files a task added under a milestone in the milestone's project, not Unassigned", () => {
    // With only a milestone filtered, sending Unassigned made the API refuse the task (TASK milestone/project mismatch).
    expect(filingOf({ milestoneId: 'm-1' }, milestones, 'p-unassigned')).toEqual({
      projectId: 'p-2',
      milestoneId: 'm-1',
    });
  });

  it('files in the first filtered project, else Unassigned, when no milestone is filtered', () => {
    expect(filingOf({ projectIds: ['p-3', 'p-4'] }, milestones, 'p-unassigned')).toEqual({
      projectId: 'p-3',
      milestoneId: null,
    });
    expect(filingOf({}, milestones, 'p-unassigned')).toEqual({
      projectId: 'p-unassigned',
      milestoneId: null,
    });
  });

  it('sends a filtered milestone the list does not have without a project, for the API to resolve', () => {
    // Dropping it filed the task under Unassigned without a word; guessing a project made the API refuse a real milestone.
    expect(
      filingOf({ milestoneId: 'm-gone', projectIds: ['p-3'] }, milestones, 'p-unassigned'),
    ).toEqual({
      projectId: undefined,
      milestoneId: 'm-gone',
    });
  });
});
