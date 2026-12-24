import { BarList, ChartRow, Panel } from '@oppenheimer/design-system-web';
import type { SessionAnalytics } from '@oppenheimer/frontend-consumer';
import { useSuspenseHosts } from '@oppenheimer/frontend-consumer/react';
import { formatWorkTime } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { shareOf } from '../../lib/analytics-view';

const PLACE_TONE = { worktree: 'chart-1', folder: 'chart-2', cloud: 'chart-3' } as const;

/**
 * Where the range's sessions ran: by place (a worktree, a folder, the cloud)
 * and by host, with the agents' working time there. Host uptime is not
 * logged, so the panel says it is not measured rather than leaving it out.
 */
export function SessionsPlaces({ data, locale }: { data: SessionAnalytics; locale: string }) {
  const { t } = useTranslation();
  // A refetch that fails is not drawn here: the names it last read stay, and
  // a host removed since keeps its sessions under a name that says so.
  const names = useSuspenseHosts(
    (hosts) => new Map(hosts.map((host) => [host.id, host.name])),
  ).data;
  const total = data.places.reduce((sum, row) => sum + row.sessions, 0);
  const onHosts = data.hosts.reduce((sum, row) => sum + row.sessions, 0);

  return (
    <Panel title={t('analytics.sessions.places.title')} meta={t('analytics.sessions.places.note')}>
      <div className="flex flex-col">
        {data.places.map((row) => (
          <ChartRow
            key={row.place}
            tone={PLACE_TONE[row.place]}
            label={t(`analytics.sessions.places.${row.place}`)}
            value={row.sessions}
            share={`${shareOf(row.sessions, total)}%`}
          />
        ))}
      </div>
      {data.hosts.length ? (
        <BarList
          rows={data.hosts.map((row) => ({
            key: row.hostId,
            label: names.get(row.hostId) ?? t('analytics.sessions.places.unknownHost'),
            value: row.sessions,
            share: shareOf(row.sessions, onHosts),
            detail: t('analytics.sessions.places.hostDetail', {
              count: row.sessions,
              working: formatWorkTime(row.workingSeconds, locale),
            }),
          }))}
        />
      ) : null}
    </Panel>
  );
}
