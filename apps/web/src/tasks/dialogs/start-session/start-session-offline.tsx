import { Callout } from '@oppenheimer/design-system-web';
import type { HostEntity } from '@oppenheimer/frontend-consumer';
import { RelativeTime } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/** That the session waits for its offline host, and since when the host has been away. */
export function StartSessionOffline({ host }: { host: HostEntity }) {
  const { t } = useTranslation();
  return (
    <Callout tone="warning">
      {host.lastSeenAt ? (
        <RelativeTime date={host.lastSeenAt}>
          {(when) => t('tasks.start.offlineSince', { host: host.name, when: when ?? '' })}
        </RelativeTime>
      ) : (
        t('tasks.start.offline', { host: host.name })
      )}
    </Callout>
  );
}
