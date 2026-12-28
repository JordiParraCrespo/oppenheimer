import type { TaskEntity } from '@oppenheimer/frontend-consumer';
import type { useMoveTask } from '@oppenheimer/frontend-consumer/react';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import type { MouseEvent } from 'react';
import { cardClickPick, OWNS_PRESS } from '../lib/card-selection';
import type { useCardSelection } from './use-card-selection';

const board = getRouteApi('/_authenticated/plan/');

/**
 * What a person does on one card: a click opens its task, or picks the card
 * (`cardClickPick`); the check moves it to Done and back; Start opens Start
 * session; the session chip opens the session.
 */
export function useCardActions(
  move: ReturnType<typeof useMoveTask>,
  selection: ReturnType<typeof useCardSelection>,
) {
  const navigate = board.useNavigate();
  const go = useNavigate();

  return {
    click: (event: MouseEvent<HTMLElement>, taskId: string) => {
      // The card's own controls (the check, Start, the session) are theirs.
      if ((event.target as HTMLElement).closest(OWNS_PRESS)) return;
      const how = cardClickPick(event, selection.selecting);
      if (how) {
        // Shift-click would otherwise select the text between the two cards.
        event.preventDefault();
        window.getSelection()?.removeAllRanges();
        selection.pick(taskId, how);
        return;
      }
      navigate({ search: (previous) => ({ ...previous, task: taskId }) });
    },
    toggleDone: (task: TaskEntity) =>
      move.mutate({ id: task.id, status: task.isDone ? 'todo' : 'done', afterTaskId: null }),
    start: (taskId: string) => navigate({ search: (previous) => ({ ...previous, start: taskId }) }),
    openSession: (sessionId: string) => go({ to: '/sessions/$sessionId', params: { sessionId } }),
  };
}
