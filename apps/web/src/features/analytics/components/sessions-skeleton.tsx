import { Panel, PanelGrid, Skeleton } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsKpi } from './analytics-kpi';

const FIGURES = [
  'waited',
  'answer',
  'working',
  'started',
  'failedStarts',
  'restarts',
  'perTask',
  'pulls',
] as const;

/** The table's rows, each a name of its own length. */
const ROWS = ['w-48', 'w-36', 'w-56', 'w-40'];

const BARS = ['h-[40%]', 'h-[55%]', 'h-[35%]', 'h-[60%]', 'h-[45%]', 'h-[70%]', 'h-[50%]'];

/**
 * The Sessions tab before it answers, in the order it lands: the tiles with
 * their labels, the agent time and waiting panels, the starts, where they
 * run and the table, each under its title, so no heading moves.
 */
export function SessionsSkeleton() {
  const { t } = useTranslation();
  const chart = (
    <div aria-hidden className="flex h-55 items-end gap-3 pl-10.5">
      {BARS.map((height, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a bar's place is its identity.
        <Skeleton key={index} shape="sm" className={`min-w-0 flex-1 ${height}`} />
      ))}
    </div>
  );
  return (
    <div aria-busy className="contents">
      <LoadingStatus />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {FIGURES.map((key) => (
          <AnalyticsKpi
            key={key}
            label={t(`analytics.sessions.cards.${key}`)}
            value={<Skeleton shape="sm" className="inline-block h-6 w-24 align-middle" />}
          />
        ))}
      </div>
      <PanelGrid>
        <Panel title={t('analytics.sessions.time.title')}>{chart}</Panel>
        <Panel title={t('analytics.sessions.waiting.title')}>{chart}</Panel>
      </PanelGrid>
      <Panel title={t('analytics.sessions.starts.title')}>{chart}</Panel>
      <Panel title={t('analytics.sessions.places.title')}>
        {/* A block stands in here: the places and hosts are one shape until they land. */}
        <Skeleton shape="sm" className="h-28 w-full" />
      </Panel>
      <Panel title={t('analytics.sessions.breakdown.sessions')}>
        {ROWS.map((width) => (
          <div key={width} className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-3">
              <Skeleton shape="sm" className={`h-3 ${width}`} />
              <Skeleton shape="sm" className="h-3 w-12" />
            </div>
            <Skeleton shape="sm" className="h-1.5 w-full" />
            <Skeleton shape="sm" className="h-2.5 w-72" />
          </div>
        ))}
      </Panel>
    </div>
  );
}
