import type { BotRoutineEntity } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';
import { routineMoment, taskWhen } from '../../../../../../lib/routine-text';

/** The line under a task's name: when it runs, and before it that it is paused; while a run goes on, only that. */
export function taskNote(
  task: BotRoutineEntity,
  running: boolean,
  locale: string,
  t: TFunction,
): string {
  if (running) return t('bots.settings.routines.running');
  const when = taskWhen(task, locale, t);
  return task.isPaused ? t('bots.chat.panel.tasks.pausedWhen', { when }) : when;
}

/** An open task's next run, where one is coming. Its past ones are listed under it. */
export function taskRuns(task: BotRoutineEntity, locale: string, t: TFunction): string | undefined {
  return task.comingRunAt
    ? t('bots.chat.panel.tasks.next', { when: routineMoment(task.comingRunAt, locale) })
    : undefined;
}
