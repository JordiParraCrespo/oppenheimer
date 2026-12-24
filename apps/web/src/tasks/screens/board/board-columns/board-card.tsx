import { TaskCard, TaskSessionChip } from '@oppenheimer/design-system-web';
import type { cardView, sessionLineOf, TaskEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { SESSION_STATUS } from '../../../lib/session-state';
import type { useCardActions } from './hooks/use-card-actions';

/**
 * A task's card on the board. `lifted` is the copy under the pointer while it
 * is dragged: it is never picked, offers no Start, and carries no id for the
 * marquee to hit.
 */
export function BoardCard({
  task,
  view,
  session,
  picked,
  lifted = false,
  actions,
}: {
  task: TaskEntity;
  view: ReturnType<typeof cardView>;
  /** The session the card names, if the task has one. */
  session: ReturnType<typeof sessionLineOf>;
  picked: boolean;
  lifted?: boolean;
  actions: ReturnType<typeof useCardActions>;
}) {
  const { t } = useTranslation();
  return (
    <TaskCard
      title={view.title}
      notes={view.notes || undefined}
      done={view.done}
      checkLabel={t(view.done ? 'tasks.card.markNotDone' : 'tasks.card.markDone')}
      onToggleDone={() => actions.toggleDone(task)}
      selected={!lifted && picked}
      data-task-id={lifted ? undefined : task.id}
      project={view.projectName ?? undefined}
      milestone={view.milestoneName ?? undefined}
      due={view.due ?? undefined}
      dueTone={view.dueTone}
      priority={view.priority}
      priorityLabel={
        view.priority
          ? t('tasks.card.priority', { level: t(`tasks.priority.${view.priority}`) })
          : undefined
      }
      startLabel={t('tasks.card.start')}
      onStart={lifted || task.sessions.length > 0 ? undefined : () => actions.start(task.id)}
      onClick={(event) => actions.click(event, task.id)}
      session={
        session ? (
          <TaskSessionChip
            state={SESSION_STATUS[session.state]}
            word={t(`tasks.sessionState.${session.state}`)}
            name={session.name}
            more={session.others}
            aria-label={t('tasks.card.openSession', { name: session.name })}
            onClick={(event) => {
              event.stopPropagation();
              actions.openSession(session.sessionId);
            }}
          />
        ) : undefined
      }
    />
  );
}
