import { Button, FieldDescription } from '@oppenheimer/design-system-web';
import { type BoardFilter, filingOf } from '@oppenheimer/frontend-consumer';
import {
  useCreateTask,
  useDeleteTask,
  useMilestone,
  useProject,
  useProjectsBySlugs,
  useSuspenseTaskDialog,
  useUpdateTask,
  useVoiceDictation,
} from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import {
  ConfirmDialog,
  ErrorAlert,
  notifySuccess,
  UNASSIGNED_SLUG,
} from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TaskEditorSkeleton } from '../components/task-editor-skeleton';
import { TaskForm } from '../forms/task-form';
import { useMilestoneFieldSearch } from '../hooks/use-milestone-field-search';
import { useProjectFieldSearch } from '../hooks/use-project-field-search';
import { useToday } from '../hooks/use-today';
import {
  newTaskValues,
  type TaskFormOutput,
  taskChangesOf,
  taskInputOf,
  taskValues,
} from '../lib/task-form';
import { TaskSessionsRow } from './task-sessions-row';
import { TaskWorkedByRow } from './task-worked-by-row';

/**
 * The task dialog's body: the task, read by its id (or a new one's values, filed where the
 * board is filtered), the projects and milestones its rows offer, and the three
 * writes. The form takes values and hands them back; an edit sends only
 * the fields it changed. It reads under
 * Suspense, in the dialog's `QueryState`; a refetch that fails keeps the
 * form and says so above it.
 */
export function TaskEditor({
  taskId,
  filter = {},
  onClose,
  onStartSession,
}: {
  taskId?: string;
  filter?: BoardFilter;
  onClose: () => void;
  onStartSession: (taskId: string) => void;
}) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const voice = useVoiceDictation();
  const today = useToday();
  const { task, projects, milestones, error } = useSuspenseTaskDialog(taskId);
  const projectSearch = useProjectFieldSearch();
  // The task's milestone, or for a new task the one the board is filtered to, read by id: the
  // walk of the milestones may have stopped before it.
  const wanted = taskId ? (task?.milestoneId ?? undefined) : filter.milestoneId;
  const filedUnder = useMilestone(wanted);
  const walked = wanted !== undefined && milestones.some((row) => row.id === wanted);
  const offered = filedUnder.data && !walked ? [...milestones, filedUnder.data] : milestones;
  // The project the field starts on, read by id so it is named past the walk of every project.
  const startsIn = task?.projectId ?? filedUnder.data?.projectId ?? filter.projectIds?.[0];
  const filedInRead = useProject(startsIn);
  const filedIn = filedInRead.data;
  // A project past the walk the form starts on: until it is read, the field could not name it.
  const needsFiledIn =
    startsIn !== undefined && filedIn === undefined && !projects.some((row) => row.id === startsIn);
  // A new task with no filter files under Unassigned, the oldest project, so the walk of the
  // projects (newest first) may stop before it: read it by its address name then.
  const walkedUnassigned = projects.find((row) => row.isUnassigned);
  const needsUnassigned = !taskId && !wanted && !filter.projectIds?.length && !walkedUnassigned;
  const unassignedRead = useProjectsBySlugs(needsUnassigned ? [UNASSIGNED_SLUG] : []);
  const readUnassigned = unassignedRead.isPlaceholderData
    ? undefined
    : unassignedRead.data?.find((row) => row.isUnassigned);
  // The Milestone field searches the API within the project the form starts on.
  const milestoneSearch = useMilestoneFieldSearch(
    startsIn ?? (walkedUnassigned ?? readUnassigned)?.id,
  );
  const [deleting, setDeleting] = useState(false);
  // Once drawn, the form stays: a task filed elsewhere meanwhile has a milestone or a project to
  // read, and waiting for it again would take away what was typed.
  const [drawn, setDrawn] = useState(false);
  // Only Remove from TODO pressed in this dialog, not a copy of the task's flag, which another
  // writer may change while it is open: the row shows the live flag, and Save sends `offTodo`
  // only when the reader pressed Remove. A day picked after it drops it, and the server's rule
  // puts the task back on To do.
  const [removed, setRemoved] = useState(false);
  const create = useCreateTask({
    onSuccess: () => {
      notifySuccess('taskAdded');
      onClose();
    },
  });
  const update = useUpdateTask({ onSuccess: onClose });
  const remove = useDeleteTask({
    onSuccess: () => {
      notifySuccess('taskDeleted');
      onClose();
    },
  });

  const alert = <ErrorAlert error={error} fallback={t('tasks.dialog.loadFailed')} />;
  if (taskId && !task)
    return (
      <>
        {alert}
        <FieldDescription>{t('tasks.dialog.gone')}</FieldDescription>
      </>
    );

  // A new task files under the filter's milestone's project, and a task filed under a milestone
  // past the walk names it only once it is read, so the form waits for it.
  if (!drawn && wanted !== undefined && !walked && filedUnder.isPending)
    return <TaskEditorSkeleton existing={Boolean(task)} />;
  // The same for Unassigned, when the walk stopped before it.
  if (!drawn && needsUnassigned && !readUnassigned && unassignedRead.isFetching)
    return <TaskEditorSkeleton existing={false} />;
  // And for the project it starts on, past the walk.
  if (!drawn && needsFiledIn && filedInRead.isPending)
    return <TaskEditorSkeleton existing={Boolean(task)} />;
  // Any of these reads failing would draw the form filed elsewhere, so the dialog says so
  // instead; a form already drawn stays, under the same alert.
  const filingRead =
    wanted !== undefined && !walked && filedUnder.isError && !filedUnder.data
      ? filedUnder
      : needsUnassigned && !readUnassigned && unassignedRead.isError
        ? unassignedRead
        : needsFiledIn && filedInRead.isError
          ? filedInRead
          : undefined;
  const filingAlert = filingRead ? (
    <ErrorAlert
      error={filingRead.error}
      fallback={t('tasks.dialog.loadFailed')}
      action={
        <Button variant="ghost" size="sm" onClick={() => void filingRead.refetch()}>
          {t('common.retry')}
        </Button>
      }
    />
  ) : null;
  if (filingAlert && !drawn) return filingAlert;

  if (!drawn) setDrawn(true);

  // Unassigned may also be the project the form starts on, read by id past the walk.
  const unassigned =
    walkedUnassigned ?? readUnassigned ?? (filedIn?.isUnassigned ? filedIn : undefined);
  const choices = [
    ...(unassigned ? [{ id: unassigned.id, name: t('tasks.sidebar.unassigned') }] : []),
    ...projects.filter((row) => !row.isUnassigned),
    ...(filedIn && !filedIn.isUnassigned && !projects.some((row) => row.id === filedIn.id)
      ? [filedIn]
      : []),
  ];
  const filing = filingOf(filter, offered, unassigned?.id);
  const values = task
    ? taskValues(task)
    : newTaskValues(filing.projectId ?? '', filing.milestoneId);
  const pending = create.isPending || update.isPending;
  const failure = create.error ?? update.error;
  const submit = (next: TaskFormOutput) => {
    if (!task) {
      create.mutate(taskInputOf(next));
      return;
    }
    const changes = taskChangesOf(task, next);
    // Remove from TODO takes the day off too, one somebody gave it meanwhile included.
    const input = removed ? { ...changes, focusDate: null, offTodo: true } : changes;
    if (Object.keys(input).length === 0) onClose();
    else update.mutate({ id: task.id, input });
  };

  return (
    <div className="flex flex-col gap-5">
      {alert}
      {filingAlert}
      <TaskForm
        values={values}
        projects={choices}
        projectSearch={projectSearch}
        milestones={offered}
        milestoneSearch={milestoneSearch}
        today={today}
        sessions={
          task ? (
            <>
              <TaskWorkedByRow task={task} />
              <TaskSessionsRow task={task} onStartSession={onStartSession} />
            </>
          ) : null
        }
        voice={voice}
        pending={pending}
        error={failure ? resolveError(failure, t('tasks.dialog.saveFailed')) : null}
        submitLabel={t(task ? 'tasks.dialog.save' : 'tasks.dialog.add')}
        onSubmit={submit}
        onCancel={onClose}
        onDelete={task ? () => setDeleting(true) : undefined}
        offTodo={
          task && !task.isDone
            ? { value: removed || task.offTodo, onChange: setRemoved }
            : undefined
        }
      />
      {deleting && task ? (
        <ConfirmDialog
          title={t('tasks.dialog.deleteTitle', { title: task.title })}
          description={t('tasks.dialog.deleteDescription')}
          confirmLabel={t('tasks.dialog.delete')}
          pendingLabel={t('tasks.dialog.deleting')}
          pending={remove.isPending}
          error={remove.error}
          errorFallback={t('tasks.dialog.deleteFailed')}
          onClose={() => setDeleting(false)}
          onConfirm={() => remove.mutate(task.id)}
        />
      ) : null}
    </div>
  );
}
