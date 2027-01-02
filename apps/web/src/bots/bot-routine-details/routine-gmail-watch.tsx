import { useGmailConnections } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { RoutineGmailHealth } from './routine-gmail-health';

/** How the Gmail accounts a routine waits on are doing, read where one is waited on. */
export function RoutineGmailWatch({
  connectionIds,
  moment,
}: {
  connectionIds: readonly string[];
  moment: (at: Date) => string;
}) {
  const { t } = useTranslation();
  const { data: connections, error } = useGmailConnections({ enabled: true });

  return (
    <>
      {connections ? (
        <RoutineGmailHealth
          connectionIds={connectionIds}
          connections={connections}
          moment={moment}
        />
      ) : null}
      <ErrorAlert error={error} fallback={t('bots.settings.routines.health.loadFailed')} />
    </>
  );
}
