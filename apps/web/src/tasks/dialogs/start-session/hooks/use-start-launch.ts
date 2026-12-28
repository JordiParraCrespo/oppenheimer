import type { TaskEntity } from '@oppenheimer/frontend-consumer';
import { useStartTaskSession } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type StartRepository,
  type StartSessionValues,
  toStartSession,
} from '../../../lib/start-session';

/**
 * Starting the session the form describes: a start closes the dialog and says
 * whether it runs now or waits for its host; a refusal keeps the form with
 * why. The idempotency key is this form's, so a retried submit does not start
 * two sessions.
 */
export function useStartLaunch(onStarted: () => void) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const launch = useStartTaskSession({
    onSuccess: (started) => {
      notifySuccess(
        started.hints.includes('host_offline') ? 'taskSessionQueued' : 'taskSessionStarted',
      );
      onStarted();
    },
  });

  return {
    start: (
      task: TaskEntity,
      values: StartSessionValues,
      repositories: readonly StartRepository[],
    ) => {
      const body = toStartSession(values, repositories);
      if (body) launch.mutate({ id: task.id, ...body, seenStatus: task.status, idempotencyKey });
    },
    pending: launch.isPending,
    error: launch.error ? resolveError(launch.error, t('tasks.start.failed')) : null,
  };
}
