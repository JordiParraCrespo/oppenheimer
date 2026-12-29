import { describe, expect, it } from 'vitest';
import { taskEntity } from '../../../testing';
import { isInColumn } from '../board';

/**
 * A board column holds the cards its filter lets through. A regression here
 * hides a picked project's cards, or shows every project for a filter that
 * names none.
 */
describe('isInColumn', () => {
  const rows = [
    taskEntity({ id: 'a', projectId: 'p-1', status: 'todo' }),
    taskEntity({ id: 'x', projectId: 'p-2', status: 'done' }),
    taskEntity({ id: 'o', projectId: 'p-2', status: 'todo' }),
    taskEntity({ id: 'q', projectId: 'p-3', status: 'todo', milestoneId: 'm-1' }),
  ];
  const todo = (filter: Parameters<typeof isInColumn>[2]) =>
    rows.filter((row) => isInColumn(row, 'todo', filter)).map((row) => row.id);

  it('holds the cards of its status in every project picked, not just the first', () => {
    expect(todo({})).toEqual(['a', 'o', 'q']);
    expect(todo({ projectIds: ['p-2', 'p-3'] })).toEqual(['o', 'q']);
  });

  it('shows nothing for a filter whose projects are gone, never every project', () => {
    expect(todo({ projectIds: [] })).toEqual([]);
  });

  it('narrows to the milestone picked', () => {
    expect(todo({ milestoneId: 'm-1' })).toEqual(['q']);
  });
});
