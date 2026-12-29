import type { StartLogReadState } from '@oppenheimer/frontend-consumer';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useStartLogStalled } from '../hooks/use-start-log-stalled';

/** Said over a start whose log has failed to read for long enough, since its line has stopped moving. */
export function StartLogAlert({ read }: { read: StartLogReadState }) {
  const { t } = useTranslation();
  const stalled = useStartLogStalled(read);
  return (
    <ErrorAlert
      error={stalled ? read.error : null}
      fallback={t('sessions.provisioning.progressFailed')}
    />
  );
}
