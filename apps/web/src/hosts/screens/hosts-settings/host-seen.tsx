import type { HostEntity } from '@oppenheimer/frontend-consumer';
import { RelativeTime } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * The frame's words for when a host was last there: "connected" while the
 * link is up, "last seen 2 days ago" once it is not, nothing for a host that
 * never connected. The minute tick lives in RelativeTime and redraws only
 * this line.
 */
export function HostSeen({ host }: { host: HostEntity }) {
  const { t } = useTranslation();
  if (host.online) return t('hosts.settings.seen.connected');
  if (!host.lastSeenAt) return null;
  return (
    <RelativeTime date={host.lastSeenAt}>
      {(when) => t('hosts.settings.seen.lastSeen', { when: when ?? t('hosts.settings.seen.now') })}
    </RelativeTime>
  );
}
