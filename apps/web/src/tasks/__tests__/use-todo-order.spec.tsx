import { activeAccountStore } from '@oppenheimer/frontend-core';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useTodoOrder } from '../screens/todo/todo-list/hooks/use-todo-order';
import { storedTodoOrder } from '../screens/todo/todo-list/lib/todo-order';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

/**
 * A row on To do stays where it was first drawn. Ticking a task moves it to
 * the top of Done on the board, and a session starting moves it to In
 * progress, so the day's own order (by rank) would put it somewhere else.
 * What breaks this: a new rank that reshuffles the rows, a task added since
 * that pushes the others down, or a project filter that loses the hidden
 * rows' places.
 */
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const DAY = '2026-11-09';

describe('useTodoOrder', () => {
  it('keeps every row in place when the ranks change, and pins it on this device', () => {
    const { result, rerender } = renderHook(({ ids }) => useTodoOrder(DAY, DAY, ids), {
      initialProps: { ids: ['a', 'b', 'c'] },
    });
    rerender({ ids: ['c', 'b', 'a'] });
    expect(result.current.order).toEqual(['a', 'b', 'c']);
    expect(storedTodoOrder(DAY)).toEqual(['a', 'b', 'c']);
  });

  it('puts a task new to the day at the foot, whatever its rank', () => {
    const { result, rerender } = renderHook(({ ids }) => useTodoOrder(DAY, DAY, ids), {
      initialProps: { ids: ['a', 'b', 'c'] },
    });
    rerender({ ids: ['early', 'b', 'a', 'c'] });
    expect(result.current.order).toEqual(['a', 'b', 'c', 'early']);
    expect(storedTodoOrder(DAY)).toEqual(['a', 'b', 'c', 'early']);
  });

  it('keeps the places of rows a filter hides', () => {
    const { result, rerender } = renderHook(({ ids }) => useTodoOrder(DAY, DAY, ids), {
      initialProps: { ids: ['a', 'b', 'c'] },
    });
    rerender({ ids: ['c', 'a'] });
    expect(result.current.order).toEqual(['a', 'c']);
    rerender({ ids: ['c', 'b', 'a'] });
    expect(result.current.order).toEqual(['a', 'b', 'c']);
  });
});
