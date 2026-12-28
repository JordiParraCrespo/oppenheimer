import { Button, FieldDescription } from '@oppenheimer/design-system-web';
import type { BoardFilter } from '@oppenheimer/frontend-consumer';
import { useSuspenseTaskDialog, useVoiceDictation } from '@oppenheimer/frontend-consumer/react';
import { ConfirmDialog, ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useProjectFieldSearch } from '../../hooks/use-project-field-search';
import { useToday } from '../../hooks/use-today';
import { newTaskValues, taskValues } from '../../lib/task-form';
import { useTaskDelete } from './hooks/use-task-delete';
import { useTaskFiling } from './hooks/use-task-filing';
import { useTaskSave } from './hooks/use-task-save';
import { TaskEditorSkeleton } from './task-editor-skeleton';
import { TaskForm } from './task-form';
import { TaskSessionsRow } from './task-sessions-row/task-sessions-row';
import { TaskWorkedByRow } from './task-worked-by-row';

/**
 * The task dialog's body: the task, read by its id (or a new one's values,
 * filed where the board is filtered), the projects and milestones its rows
 * offer (`useTaskFiling`), the save (`useTaskSave`) and the delete
 * (`useTaskDelete`). The form takes values and hands them back. It reads under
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
  const voice = useVoiceDictation();
  const today = useToday();
  const { task, projects, milestones, error } = useSuspenseTaskDialog(taskId);
  const projectSearch = useProjectFieldSearch();
  const { drawn, waiting, failed, ...filed } = useTaskFiling({
    taskId,
    task,
    filter,
    projects,
    milestones,
  });
  const save = useTaskSave(task, onClose);
  const removal = useTaskDelete(onClose);

  const alert = <ErrorAlert error={error} fallback={t('tasks.dialog.loadFailed')} />;
  if (taskId && !task)
    return (
      <>
        {alert}
        <FieldDescription>{t('tasks.dialog.gone')}</FieldDescription>
      </>
    );
  if (waiting) return <TaskEditorSkeleton existing={Boolean(task)} />;
  const filingAlert = failed ? (
    <ErrorAlert
      error={failed.error}
      fallback={t('tasks.dialog.loadFailed')}
      action={
        <Button variant="ghost" size="sm" onClick={() => void failed.refetch()}>
          {t('common.retry')}
        </Button>
      }
    />
  ) : null;
  if (!drawn) return filingAlert;

  return (
    <div className="flex flex-col gap-5">
      {alert}
      {filingAlert}
      <TaskForm
        values={
          task
            ? taskValues(task)
            : newTaskValues(filed.filing.projectId ?? '', filed.filing.milestoneId)
        }
        projects={filed.projects}
        projectSearch={projectSearch}
        milestones={filed.milestones}
        milestoneSearch={filed.milestoneSearch}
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
        pending={save.pending}
        error={save.error}
        submitLabel={t(task ? 'tasks.dialog.save' : 'tasks.dialog.add')}
        onSubmit={save.submit}
        onCancel={onClose}
        onDelete={task ? removal.ask : undefined}
        offTodo={save.offTodo}
      />
      {removal.asking && task ? (
        <ConfirmDialog
          title={t('tasks.dialog.deleteTitle', { title: task.title })}
          description={t('tasks.dialog.deleteDescription')}
          confirmLabel={t('tasks.dialog.delete')}
          pendingLabel={t('tasks.dialog.deleting')}
          pending={removal.pending}
          error={removal.error}
          errorFallback={t('tasks.dialog.deleteFailed')}
          onClose={removal.cancel}
          onConfirm={() => removal.confirm(task.id)}
        />
      ) : null}
    </div>
  );
}
