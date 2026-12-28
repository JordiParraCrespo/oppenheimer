import {
  Button,
  Callout,
  DialogDescription,
  FieldDescription,
} from '@oppenheimer/design-system-web';
import { startDefaults } from '@oppenheimer/frontend-consumer';
import {
  useCloudAgentStatus,
  useProject,
  useSuspenseStartSession,
  useVoiceDictation,
} from '@oppenheimer/frontend-consumer/react';
import { AppError } from '@oppenheimer/frontend-core';
import { ErrorAlert, LoadingStatus, useModelFavourites } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useStartLaunch } from './hooks/use-start-launch';
import { useStartRepositories } from './hooks/use-start-repositories';
import { cloudHostOptions, hostOptions } from './lib/host-options';
import { placeOptions } from './lib/start-session';
import { StartSessionAccount } from './start-session-account';
import { StartSessionBranch } from './start-session-branch';
import { StartSessionFolder } from './start-session-folder';
import { StartSessionForm } from './start-session-form';
import { StartSessionOffline } from './start-session-offline';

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
  const [favourites, setFavourites] = useModelFavourites();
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
  const hostOf = (hostId: string) => hosts.find((row) => row.id === hostId);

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
        voice={voice}
        branch={(repository, value, onValueChange) => (
          <StartSessionBranch repository={repository} value={value} onValueChange={onValueChange} />
        )}
        folder={(hostId, value, onValueChange) => (
          <StartSessionFolder hostId={hostId} value={value} onValueChange={onValueChange} />
        )}
        favourites={favourites}
        onFavouritesChange={setFavourites}
        {...choices}
        hosts={hostOptions(hosts, t)}
        cloudHosts={cloudHostOptions(hosts, t)}
        account={(hostId) => {
          const host = hostOf(hostId);
          return host ? <StartSessionAccount host={host} /> : null;
        }}
        places={placeOptions(t, (provider) =>
          Boolean(cloudStatus?.providers.some((row) => row.id === provider && row.connected)),
        )}
        online={(hostId) => Boolean(hostOf(hostId)?.online)}
        offline={(hostId) => {
          const host = hostOf(hostId);
          return host && !host.online ? <StartSessionOffline host={host} /> : null;
        }}
        homeOffline={(hostId) => {
          const host = hostOf(hostId);
          return host ? (
            <Callout tone="warning">{t('tasks.start.homeOffline', { host: host.name })}</Callout>
          ) : null;
        }}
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
