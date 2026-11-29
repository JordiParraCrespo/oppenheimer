import { StatusDot } from '@oppenheimer/design-system-web';
import type { GmailConnectionEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { gmailWatchLine } from '@/features/bots/lib/routine-health';

/**
 * How each Gmail account a routine waits on is doing, apart from its runs: a
 * disconnected, failing or reset account says so, so its routine's silence is
 * never read as "no mail came".
 */
export function RoutineGmailHealth({
  connectionIds,
  connections,
  moment,
}: {
  connectionIds: readonly string[];
  connections: readonly GmailConnectionEntity[];
  moment: (at: Date) => string;
}) {
  const { t } = useTranslation();
  return (
    <ul className="flex flex-col gap-1">
      {connectionIds.map((id) => {
        const line = gmailWatchLine(
          connections.find((connection) => connection.id === id),
          moment,
          t,
        );
        return (
          <li key={id} className="min-w-0">
            <StatusDot
              state={line.state}
              density="compact"
              className="min-w-0 text-[12.5px]"
              meta={line.text}
            >
              {line.account
                ? t('bots.settings.routines.health.account', { account: line.account })
                : t('bots.settings.routines.health.gmail')}
            </StatusDot>
          </li>
        );
      })}
    </ul>
  );
}
