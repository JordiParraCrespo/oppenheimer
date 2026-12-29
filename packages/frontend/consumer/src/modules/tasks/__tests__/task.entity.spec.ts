import { describe, expect, it } from 'vitest';
import { taskEntity } from '../../../testing';
import { compareRank, MilestoneEntity, TaskEntity } from '../task.entity';

const task = (
  overrides: Partial<{
    status: TaskEntity['status'];
    rank: string;
    dueDate: string | null;
    priority: TaskEntity['priority'];
    sessions: TaskEntity['sessions'];
  }>,
) =>
  taskEntity({
    id: 't',
    projectId: 'p',
    status: overrides.status ?? 'todo',
    rank: overrides.rank ?? 'V',
    title: 'Title',
    dueDate: overrides.dueDate ?? null,
    priority: overrides.priority ?? null,
    sessions: overrides.sessions ?? [],
    createdAt: new Date(),
    updatedAt: new Date(),
  });

/**
 * What the board reads off a task. A regression here shows a Done task as
 * overdue in red, orders a column by locale instead of by key, or sends the
 * card's session line to a session linked later instead of the one it started.
 */
describe('TaskEntity', () => {
  it('is overdue only while open and due before today', () => {
    expect(task({ dueDate: '2026-10-04' }).isOverdue('2026-10-05')).toBe(true);
    expect(task({ dueDate: '2026-10-05' }).isOverdue('2026-10-05')).toBe(false);
    expect(task({ dueDate: '2026-10-04', status: 'done' }).isOverdue('2026-10-05')).toBe(false);
  });

  it('orders a column byte by byte, as the API does', () => {
    const ranks = ['a', 'Z', 'V0', 'V'].map((rank) => task({ rank }));
    expect(ranks.sort(compareRank).map((t) => t.rank)).toEqual(['V', 'V0', 'Z', 'a']);
  });

  it('keeps the person’s order whatever the priorities, so an urgent task never jumps the queue', () => {
    const rows = [
      task({ rank: 'c' }),
      task({ rank: 'b', priority: 'urgent' }),
      task({ rank: 'a', priority: 'low' }),
    ];
    expect(rows.sort(compareRank).map((t) => t.rank)).toEqual(['a', 'b', 'c']);
  });

  it('leads with the session it started, else the latest linked', () => {
    const linked = { sessionId: 'l', origin: 'linked' as const, linkedAt: new Date() };
    const started = { sessionId: 's', origin: 'started' as const, linkedAt: new Date() };
    expect(task({ sessions: [linked, started] }).primarySessionId).toBe('s');
    expect(task({ sessions: [linked] }).primarySessionId).toBe('l');
    expect(task({}).primarySessionId).toBeNull();
  });
});

describe('MilestoneEntity', () => {
  it('is complete only when it has tasks and all are done', () => {
    expect(new MilestoneEntity('g', 'p', 'G', null, null, 0, 0, new Date()).isComplete).toBe(false);
    expect(new MilestoneEntity('g', 'p', 'G', null, null, 1, 4, new Date()).percent).toBe(25);
    expect(new MilestoneEntity('g', 'p', 'G', null, null, 2, 2, new Date()).isComplete).toBe(true);
  });
});
