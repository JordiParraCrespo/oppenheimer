import {
  type BoardFilter,
  cardView,
  dueDayLabel,
  sessionLineOf,
  type TaskEntity,
} from '@oppenheimer/frontend-consumer';
import { useSuspenseBoardColumns } from '@oppenheimer/frontend-consumer/react';
import { formatCalendarDay, useLocale } from '@oppenheimer/frontend-web';
import { TASK_STATUSES, type TaskStatus } from '@oppenheimer/shared/schemas/task';
import { useTranslation } from 'react-i18next';
import { useToday } from '../../../../hooks/use-today';

/** A column as it is read: its cards so far, how many it holds, and the way to its next page. */
export type BoardColumn = ReturnType<typeof useSuspenseBoardColumns>['columns'][TaskStatus];

/**
 * The board as it is read, and what a card says of its task: `viewOf` its
 * text, tags and due day, `sessionOf` the session it names. `ids` are each
 * column's cards in board order, `order` all of them, column by column.
 * Suspends until the columns' first pages answer.
 */
export function useBoardCards(filter: BoardFilter) {
  const { t } = useTranslation();
  const locale = useLocale();
  const today = useToday();
  // A refetch that fails is not drawn here: the board draws `error` above the columns.
  const read = useSuspenseBoardColumns(filter);
  const projectNames = new Map(
    read.projects.map((row) => [row.id, row.isUnassigned ? null : row.name]),
  );
  const milestones = new Map(read.milestones.map((row) => [row.id, row]));
  const sessions = new Map(read.sessions.map((row) => [row.id, row]));
  const hosts = new Map(read.hosts.map((row) => [row.id, row]));
  const tasks = TASK_STATUSES.flatMap((status) => read.columns[status].tasks);

  const words = {
    today: t('tasks.dates.today'),
    tomorrow: t('tasks.dates.tomorrow'),
    yesterday: t('tasks.dates.yesterday'),
  };
  const context = {
    filter,
    today,
    projectName: (id: string) => projectNames.get(id) ?? null,
    milestoneName: (id: string) => milestones.get(id)?.name ?? null,
    dayLabel: (iso: string) =>
      dueDayLabel(iso, today, words, (day) => formatCalendarDay(day, locale, 'short')),
  };

  return {
    columns: read.columns,
    error: read.error,
    milestones: read.milestones,
    unassignedId: read.projects.find((row) => row.isUnassigned)?.id,
    byId: new Map(tasks.map((task) => [task.id, task])),
    order: tasks.map((task) => task.id),
    ids: Object.fromEntries(
      TASK_STATUSES.map((status) => [status, read.columns[status].tasks.map((task) => task.id)]),
    ),
    viewOf: (task: TaskEntity) => cardView(task, context),
    sessionOf: (task: TaskEntity) => sessionLineOf(task, sessions, hosts),
  };
}
