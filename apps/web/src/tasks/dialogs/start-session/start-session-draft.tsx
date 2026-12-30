import { Button, DialogDescription, FieldDescription } from '@oppenheimer/design-system-web';
import { startDefaults } from '@oppenheimer/frontend-consumer';
import {
  useCloudAgentStatus,
  useProject,
  useSuspenseStartSession,
  useVoiceDictation,
} from '@oppenheimer/frontend-consumer/react';
import { AppError } from '@oppenheimer/frontend-core';
import { ErrorAlert, LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useStartLaunch } from './hooks/use-start-launch';
import { useStartRepositories } from './hooks/use-start-repositories';
import { StartSessionForm } from './start-session-form';

/**
 * Start session's form, in `StartSessionDialog`'s `QueryState.Data`: it reads
 * the task it is given (by its id), the projects and the hosts with their
 * presence under Suspense, side by side, and finds the task's project. Whether
 * the reader has a Cursor key is read beside them, without holding the form:
 * until it answers, Cursor is offered disabled. The repositories are read the
 * same way (`useStartRepositories`), and the start is `useStartLaunch`. A task
 * or project that is gone says so instead of the form. A refetch that fails
 * keeps the form and says so above it.
 */
export function StartSessionDraft({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { task, projects, hosts, error } = useSuspenseStartSession(taskId);
  const { data: cloudStatus } = useCloudAgentStatus();
  // The task's project is in the walk of every project, or read by its id: a
  // walk that stopped short says nothing of a project past it.
  const inWalk = projects.find((row) => row.id === task?.projectId);
  const read = useProject(inWalk ? undefined : task?.projectId);
  const project = inWalk ?? read.data;
  const { choices, access } = useStartRepositories(project);
  const voice = useVoiceDictation(() => (project ? [project.name] : []));
  const launch = useStartLaunch(onClose);
  if (task && !project && read.isPending) return <LoadingStatus />;
  if (task && !project && read.error && !isNotFound(read.error))
    return (
      <ErrorAlert
        error={read.error}
        fallback={t('tasks.start.loadFailed')}
        action={
          <Button size="sm" variant="outline" onClick={() => void read.refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  if (!task || !project)
    return (
      <>
        <ErrorAlert error={error} fallback={t('tasks.start.loadFailed')} />
        <FieldDescription>{t('tasks.dialog.gone')}</FieldDescription>
      </>
    );
  const vendors = (cloudStatus?.providers ?? [])
    .filter((row) => row.connected)
    .map((row) => row.id);

  return (
    <div className="flex flex-col gap-4">
      <DialogDescription>{t('tasks.start.for', { title: task.title })}</DialogDescription>
      <ErrorAlert error={error} fallback={t('tasks.start.loadFailed')} />
      <ErrorAlert
        error={access.error}
        fallback={t('common.repositoryAccess.failed')}
        onDismiss={access.dismiss}
      />
      <StartSessionForm
        values={startDefaults(task, project, hosts)}
        repositories={choices}
        hosts={hosts}
        vendors={vendors}
        voice={voice}
        pending={launch.pending}
        error={launch.error}
        onCancel={onClose}
        onSubmit={(values) => launch.start(task, values, choices.repositories)}
      />
    </div>
  );
}

/** A read the API answered with 404: the project is gone, not unread. */
function isNotFound(error: Error): boolean {
  return error instanceof AppError && error.status === 404;
}
