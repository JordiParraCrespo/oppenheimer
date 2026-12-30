import type { StartLogReadState } from '@oppenheimer/frontend-consumer';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useStartLogStalled } from './hooks/use-start-log-stalled';

/**
 * Said of a start whose log keeps failing to read, since its line or its steps
 * have stopped moving. One failed read is a blip the next one clears.
 */
export function StartLogAlert({
  read,
  className,
}: {
  read: StartLogReadState;
  className?: string;
}) {
  const { t } = useTranslation();
  const stalled = useStartLogStalled(read);
  return (
    <ErrorAlert
      error={stalled ? read.error : null}
      fallback={t('sessions.provisioning.progressFailed')}
      className={className}
    />
  );
}
