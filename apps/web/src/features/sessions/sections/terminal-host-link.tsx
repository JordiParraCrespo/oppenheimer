import { Button, HostLinkChrome, type HostLinkPhase } from '@oppenheimer/design-system-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TimeAway } from '../components/time-away';
import { HostLinkFix } from './host-link-fix';

/**
 * A terminal's bottom band while its stream has a host-link phase: how long the
 * host has been away, how to fix it, and, between reconnects, a way to skip
 * the wait. `children` are the pane's own status items after those.
 */
export function TerminalHostLink({
  phase,
  awaySince,
  host,
  showLive,
  onRetryNow,
  children,
}: {
  phase: HostLinkPhase;
  awaySince: number | null;
  host: string;
  showLive: boolean;
  onRetryNow: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <HostLinkChrome
      elapsed={
        phase === 'offline' && awaySince !== null ? (
          <TimeAway since={new Date(awaySince)} />
        ) : undefined
      }
      fix={<HostLinkFix host={host} />}
      showLive={showLive}
    >
      {/* Between reconnects the ladder may be waiting up to thirty seconds;
          this skips the wait. Not while the host is away: the banner says it
          comes back on its own, and it does. */}
      {phase === 'reconnecting' ? (
        <Button variant="ghost" size="xs" onClick={onRetryNow}>
          {t('sessions.session.retryNow')}
        </Button>
      ) : null}
      {children}
    </HostLinkChrome>
  );
}
