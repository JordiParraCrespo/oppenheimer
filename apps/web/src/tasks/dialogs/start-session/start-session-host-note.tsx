import { Callout } from '@oppenheimer/design-system-web';
import type { HostEntity, startReadiness } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { StartSessionAccount } from './start-session-account';
import { StartSessionOffline } from './start-session-offline';

/**
 * What the picked host means for the start, under the pickers: the claude.ai
 * account a cloud session it `starts` runs on, that a start with no repository
 * waits for it, or that the session is queued until it is back.
 */
export function StartSessionHostNote({
  host,
  starts,
  readiness: { hold, queues },
}: {
  host: HostEntity;
  /** The host only starts the session, which runs in a cloud. */
  starts: boolean;
  readiness: ReturnType<typeof startReadiness>;
}) {
  const { t } = useTranslation();
  return (
    <>
      {starts ? <StartSessionAccount host={host} /> : null}
      {hold === 'home' ? (
        <Callout tone="warning">{t('tasks.start.homeOffline', { host: host.name })}</Callout>
      ) : null}
      {queues ? <StartSessionOffline host={host} /> : null}
    </>
  );
}
