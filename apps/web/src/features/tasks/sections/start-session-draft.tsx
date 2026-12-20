import {
  Button,
  Callout,
  DialogDescription,
  FieldDescription,
} from '@oppenheimer/design-system-web';
import { parseRepositoryKey } from '@oppenheimer/frontend-consumer';
import {
  useCloudAgentStatus,
  useInstallationRepositoriesFor,
  useInstallations,
  useProject,
  useRefreshInstallations,
  useStartInstallation,
  useStartTaskSession,
  useSuspenseStartSession,
  useVoiceDictation,
} from '@oppenheimer/frontend-consumer/react';
import { AppError } from '@oppenheimer/frontend-core';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import {
  ErrorAlert,
  LoadingStatus,
  notifySuccess,
  RelativeTime,
  useManageRepositoryAccess,
  useModelFavourites,
} from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StartSessionForm } from '../forms/start-session-form';
import {
  placeOptions,
  repositoriesStatusOf,
  startDefaults,
  startRepositories,
  toStartSession,
} from '../lib/start-session';
import { StartSessionBranch } from './start-session-branch';
import { StartSessionFolder } from './start-session-folder';

/**
 * Start session's form, in `StartSessionDialog`'s `QueryState.Data`: it reads
 * the task it is given (by its id), the projects and the hosts with their
 * presence under Suspense, side by side, and finds the task's project. Whether
 * the reader has a Cursor key is read beside them, without holding the form:
 * until it answers, Cursor is offered disabled. The repositories the
 * workspace's GitHub installations reach are read the same way: the project's
 * are offered at once, the rest join them as they load, and a read that fails
 * says so under the ones that did. A task
 * or project that is gone says so instead of the form. The idempotency key is
 * this form's, so a retried submit does not start two sessions. A refetch
 * that fails keeps the form and says so above it.
 */
export function StartSessionDraft({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const { task, projects, hosts, error } = useSuspenseStartSession(taskId);
  const { data: cloudStatus } = useCloudAgentStatus();
  // The task's project is in the walk of every project, or read by its id: a
  // walk that stopped short says nothing of a project past it.
  const inWalk = projects.find((row) => row.id === task?.projectId);
  const read = useProject(inWalk ? undefined : task?.projectId);
  const project = inWalk ?? read.data;
  const installations = useInstallations();
  // The repository picked from a search, read by id once the search moves on.
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const pickedRef = pickedKey ? parseRepositoryKey(pickedKey) : null;
  const reachable = useInstallationRepositoriesFor(
    (installations.data ?? []).map((installation) => installation.id),
    pickedRef ? [pickedRef] : [],
  );
  const manageAccess = useManageRepositoryAccess(useStartInstallation(), useRefreshInstallations());
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [favourites, setFavourites] = useModelFavourites();
  const voice = useVoiceDictation(() => (project ? [project.name] : []));
  const launch = useStartTaskSession({
    onSuccess: (started) => {
      notifySuccess(
        started.hints.includes('host_offline') ? 'taskSessionQueued' : 'taskSessionStarted',
      );
      onClose();
    },
  });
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
  const found = { task, project, hosts };
  const repositories = startRepositories(project, reachable.repositories);

  return (
    <div className="flex flex-col gap-4">
      <DialogDescription>{t('tasks.start.for', { title: task.title })}</DialogDescription>
      <ErrorAlert error={error} fallback={t('tasks.start.loadFailed')} />
      <ErrorAlert
        error={manageAccess.error}
        fallback={t('common.repositoryAccess.failed')}
        onDismiss={manageAccess.dismiss}
      />
      <StartSessionForm
        values={startDefaults(found.task, found.project, found.hosts)}
        voice={voice}
        branch={(repository, value, onValueChange) => (
          <StartSessionBranch repository={repository} value={value} onValueChange={onValueChange} />
        )}
        folder={(hostId, value, onValueChange) => (
          <StartSessionFolder hostId={hostId} value={value} onValueChange={onValueChange} />
        )}
        favourites={favourites}
        onFavouritesChange={setFavourites}
        repositories={repositories}
        repositoriesStatus={repositoriesStatusOf([installations, reachable])}
        repositoriesMore={reachable.more}
        onRepositoriesSearch={reachable.search}
        onRepositoryPicked={setPickedKey}
        onManageRepositories={manageAccess.onManage}
        hosts={found.hosts.map((host) => ({
          value: host.id,
          label: host.name,
          description: host.online ? host.summary : t('tasks.start.offlineShort'),
        }))}
        cloudHosts={found.hosts.map((host) => {
          // Offline is not "cannot": the session waits for the host, as on any place.
          const cannot = host.online && host.details.startsCloud['claude-code'] === false;
          return {
            value: host.id,
            label: host.name,
            disabled: cannot,
            // The account a cloud session runs on is the host's, so each host says whose.
            description: cannot
              ? t('tasks.start.cannotStartCloud')
              : (host.details.claudeAccount ?? t('tasks.start.accountUnknown')),
          };
        })}
        account={(hostId) => {
          const host = found.hosts.find((row) => row.id === hostId);
          if (!host) return null;
          return (
            <FieldDescription>
              {host.details.claudeAccount
                ? t('tasks.start.cloudAccount', {
                    account: host.details.claudeAccount,
                    host: host.name,
                  })
                : t('tasks.start.cloudAccountUnknown', { host: host.name })}
            </FieldDescription>
          );
        }}
        places={placeOptions(t, (provider) =>
          Boolean(cloudStatus?.providers.some((row) => row.id === provider && row.connected)),
        )}
        online={(hostId) => Boolean(found.hosts.find((row) => row.id === hostId)?.online)}
        offline={(hostId) => {
          const host = found.hosts.find((row) => row.id === hostId);
          if (!host || host.online) return null;
          return (
            <Callout tone="warning">
              {host.lastSeenAt ? (
                <RelativeTime date={host.lastSeenAt}>
                  {(when) =>
                    t('tasks.start.offlineSince', {
                      host: host.name,
                      when: when ?? '',
                    })
                  }
                </RelativeTime>
              ) : (
                t('tasks.start.offline', { host: host.name })
              )}
            </Callout>
          );
        }}
        homeOffline={(hostId) => {
          const host = found.hosts.find((row) => row.id === hostId);
          if (!host) return null;
          return (
            <Callout tone="warning">{t('tasks.start.homeOffline', { host: host.name })}</Callout>
          );
        }}
        pending={launch.isPending}
        error={launch.error ? resolveError(launch.error, t('tasks.start.failed')) : null}
        onCancel={onClose}
        onSubmit={(values) => {
          const body = toStartSession(values, repositories);
          if (body)
            launch.mutate({
              id: found.task.id,
              ...body,
              seenStatus: found.task.status,
              idempotencyKey,
            });
        }}
      />
    </div>
  );
}

/** A read the API answered with 404: the project is gone, not unread. */
function isNotFound(error: Error): boolean {
  return error instanceof AppError && error.status === 404;
}
