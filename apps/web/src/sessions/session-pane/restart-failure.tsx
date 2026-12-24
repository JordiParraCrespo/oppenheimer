import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import type { RestartStatus } from './lib/restart-status';

/** Why a stopped session did not come back; nothing while no restart has failed. */
export function RestartFailure({ status }: { status: RestartStatus }) {
  const { t } = useTranslation();
  if (status.kind === 'timed-out') {
    return <ErrorAlert message={t('sessions.closed.restartFailed')} />;
  }
  if (status.kind === 'failed') {
    return <ErrorAlert error={status.error} fallback={t('sessions.closed.restartFailed')} />;
  }
  return null;
}
