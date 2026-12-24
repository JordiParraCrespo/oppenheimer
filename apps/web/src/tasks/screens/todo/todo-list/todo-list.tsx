import {
  DragProvider,
  dragIgnore,
  EmptyState,
  IconButton,
  SortableGroup,
  SortableTodoRow,
  StatusDot,
  TaskSessionChip,
  TodoRow,
} from '@oppenheimer/design-system-web';
import { ListFilter, Play, X } from '@oppenheimer/design-system-web/icons';
import { taskSessionsOf } from '@oppenheimer/frontend-consumer';
import { useMoveTask, useSuspenseTodo, useUpdateTask } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatCalendarDay, useDragLabels, useLocale } from '@oppenheimer/frontend-web';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useScopeProject } from '../../../hooks/use-scope-project';
import { useTodoDay } from '../../../hooks/use-todo-day';
import { SESSION_STATUS } from '../../../lib/session-state';
import {
  heldByDeadline,
  type TodoEntry,
  todoDay,
  todoLabels,
  todoPlaceOf,
} from '../../../lib/todo';
import { TODO_GROUP, useTodoOrder } from './hooks/use-todo-order';
import { todoStatusOf } from './lib/todo-status';
import { TodoMove } from './todo-move';

const todo = getRouteApi('/_authenticated/plan/todo');

/** Remove: off To do, its TODO day cleared; the server puts it back on a new TODO day or due date. */
const REMOVE_FROM_TODO = { focusDate: null, offTodo: true } as const;

/**
 * The day's tasks, one list of `TodoRow`s. A tick moves a task to Done (or
 * back) in its place; the title opens the task dialog; play opens Start
 * session (`?start=`); the grip drags it into the reader's order for the day.
 * Move puts it on another TODO day unless its deadline holds it on this one
 * (`heldByDeadline`); Remove takes it off To do until Add tasks or a new due
 * date puts it back (`offTodo`).
 *
 * A task an agent is working on keeps its row and shows its session's state
 * in place of its column; one that needs the person shows a mark
 * (`todoPlaceOf`). A row stays where it was drawn (`useTodoOrder`). It reads
 * the tasks the API says the day may list, under Suspense, in the screen's
 * `QueryState`; a refetch that fails keeps the list and says so above it, as
 * does a read that could not reach every task of the day.
 */
export function TodoList() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { day, today } = useTodoDay();
  const { overdue } = todo.useSearch();
  const { projectIds } = useScopeProject();
  const navigate = todo.useNavigate();
  const go = useNavigate();
  const read = useSuspenseTodo(day, today);
  const move = useMoveTask();
  const update = useUpdateTask();
  // Its own mutation, so a failed Remove says so in its own words and a Move's alert stays its own.
  const remove = useUpdateTask();
  const projects = new Map(read.projects.map((row) => [row.id, row]));
  const milestones = new Map(read.milestones.map((row) => [row.id, row.name]));
  const sessions = new Map(read.sessions.map((row) => [row.id, row]));
  const hosts = new Map(read.hosts.map((row) => [row.id, row]));
  const dragLabels = useDragLabels();
  const options = { today, overdue: overdue !== 'off', projectIds };
  const { entries, dayHasAny } = todoDay(read.tasks, day, options);
  const places = new Map(
    entries.map((entry) => [
      entry.task.id,
      todoPlaceOf(entry.task, taskSessionsOf(entry.task, sessions, hosts)),
    ]),
  );
  const byId = new Map(entries.map((entry) => [entry.task.id, entry]));
  const { order, handlers } = useTodoOrder(
    day,
    today,
    entries.map((entry) => entry.task.id),
  );

  // Where the task stands (`todoStatusOf`): the session its place names, as a
  // chip that opens it, or a dot.
  const statusOf = (entry: TodoEntry) => {
    const place = places.get(entry.task.id) ?? todoPlaceOf(entry.task, []);
    const status = todoStatusOf(entry.task, place);
    if (status.kind === 'session') {
      const { session } = status.session;
      return (
        <TaskSessionChip
          state={SESSION_STATUS[status.session.state]}
          word={t(status.label)}
          name={session.name}
          aria-label={t('tasks.card.openSession', { name: session.name })}
          className="w-auto max-w-56 shrink"
          onClick={() => go({ to: '/sessions/$sessionId', params: { sessionId: session.id } })}
        />
      );
    }
    return (
      <StatusDot state={status.state} density="compact" className="shrink-0 text-sm text-fg-muted">
        {t(status.label)}
      </StatusDot>
    );
  };

  const toggle = (entry: TodoEntry) => {
    const { task } = entry;
    move.mutate({ id: task.id, status: task.isDone ? 'todo' : 'done', afterTaskId: null });
  };

  const actionOf = (entry: TodoEntry) => {
    const { task } = entry;
    if (task.isDone) return undefined;
    return (
      <>
        {heldByDeadline(task, day, options) ? null : (
          <TodoMove
            title={task.title}
            today={today}
            onMove={(next) => update.mutate({ id: task.id, input: { focusDate: next } })}
          />
        )}
        <IconButton
          {...dragIgnore}
          type="button"
          size="sm"
          aria-label={t('tasks.todo.remove', { title: task.title })}
          title={t('tasks.todo.removeTitle')}
          onClick={() => remove.mutate({ id: task.id, input: REMOVE_FROM_TODO })}
        >
          <X />
        </IconButton>
        <IconButton
          {...dragIgnore}
          type="button"
          size="sm"
          aria-label={t('tasks.todo.startSession', { title: task.title })}
          title={t('tasks.dialog.startSession')}
          onClick={() => navigate({ search: (previous) => ({ ...previous, start: task.id }) })}
        >
          <Play />
        </IconButton>
      </>
    );
  };

  const handlersOf = (entry: TodoEntry) => ({
    onToggle: () => toggle(entry),
    onOpen: () => navigate({ search: (previous) => ({ ...previous, task: entry.task.id }) }),
    action: actionOf(entry),
  });

  const rowOf = (entry: TodoEntry) => {
    const { task } = entry;
    const project = projects.get(task.projectId);
    const milestone = task.milestoneId ? milestones.get(task.milestoneId) : undefined;
    const when = todoLabels(entry, day, today).map((label) =>
      'date' in label
        ? t(label.key, { date: formatCalendarDay(label.date, locale) })
        : t(label.key),
    );
    return {
      title: task.title,
      detail: [milestone, ...when].filter(Boolean).join(' · '),
      time: (task.dueDate === day && task.dueTime) || undefined,
      tag: project && !project.isUnassigned ? project.name : undefined,
      done: task.isDone,
      status: statusOf(entry),
      toggleLabel: t(task.isDone ? 'tasks.card.markNotDone' : 'tasks.card.markDone'),
    };
  };

  return (
    <>
      <ErrorAlert error={read.error} fallback={t('tasks.todo.loadFailed')} />
      <ErrorAlert error={read.stoppedShort} fallback={t('tasks.todo.loadFailed')} />
      <ErrorAlert error={move.error} fallback={t('tasks.todo.toggleFailed')} />
      <ErrorAlert
        error={update.error}
        fallback={t('tasks.todo.moveFailed')}
        onDismiss={update.reset}
      />
      <ErrorAlert
        error={remove.error}
        fallback={t('tasks.todo.removeFailed')}
        onDismiss={remove.reset}
      />
      {entries.length === 0 ? (
        <EmptyState className="rounded-lg bg-card">
          {dayHasAny ? (
            <EmptyState.Header>
              <EmptyState.Media variant="icon">
                <ListFilter />
              </EmptyState.Media>
              <EmptyState.Description>{t('tasks.todo.noMatch')}</EmptyState.Description>
            </EmptyState.Header>
          ) : (
            <EmptyState.Header>
              <EmptyState.Art name="tasks" />
              <EmptyState.Title>{t('tasks.todo.emptyTitle')}</EmptyState.Title>
              <EmptyState.Description>{t('tasks.todo.empty')}</EmptyState.Description>
            </EmptyState.Header>
          )}
        </EmptyState>
      ) : (
        <DragProvider
          {...handlers}
          labels={dragLabels}
          overlay={(active) => {
            const entry = byId.get(active.id);
            return entry ? <TodoRow {...rowOf(entry)} /> : null;
          }}
        >
          <SortableGroup
            id={TODO_GROUP}
            items={order}
            accepts={['todo-row']}
            className="flex flex-col gap-2"
          >
            {order.map((id) => {
              const entry = byId.get(id);
              if (!entry) return null;
              const { task } = entry;
              return (
                <SortableTodoRow
                  key={id}
                  id={id}
                  {...rowOf(entry)}
                  gripLabel={t('tasks.todo.reorder', { title: task.title })}
                  {...handlersOf(entry)}
                />
              );
            })}
          </SortableGroup>
        </DragProvider>
      )}
    </>
  );
}
