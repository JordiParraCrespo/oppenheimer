import { Panel, PanelGrid, Skeleton, Sparkline } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsKpi } from './analytics-kpi';

/** A rising and falling line's points, as heights: a shape, not data. */
const POINTS = ['h-[40%]', 'h-[55%]', 'h-[35%]', 'h-[60%]', 'h-[45%]', 'h-[70%]', 'h-[50%]'];

const FIGURES = [
  ['analytics.cards.attended', 'chart-1'],
  ['analytics.cards.tokens', 'chart-2'],
  ['analytics.cards.cost', 'chart-3'],
  ['analytics.cards.sevenDay', 'chart-4'],
] as const;

/**
 * Analytics before the range answers: the headline's tiles with their
 * labels and a flat rule where their lines will run, and the two charts' panels with their titles, so nothing above the
 * fold moves when it lands.
 */
export function AnalyticsSkeleton() {
  const { t } = useTranslation();
  const chart = (
    <div aria-hidden className="flex h-55 items-end gap-3 pl-10.5">
      {POINTS.map((height, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a point's place is its identity.
        <Skeleton key={index} shape="sm" className={`min-w-0 flex-1 opacity-60 ${height}`} />
      ))}
    </div>
  );
  return (
    <div aria-busy className="contents">
      <LoadingStatus />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-3">
        {FIGURES.map(([key, tone]) => (
          <AnalyticsKpi
            key={key}
            tone={tone}
            label={t(key)}
            changeLabel={t('analytics.cards.vsPrevious')}
            value={<Skeleton shape="sm" className="inline-block h-8 w-28" />}
            detail={<Skeleton shape="sm" className="mt-1 h-2.5 w-24" />}
            chart={<Sparkline values={[]} />}
          />
        ))}
      </div>
      <PanelGrid>
        <Panel title={t('analytics.time.title')}>{chart}</Panel>
        <Panel title={t('analytics.tokens.title')}>{chart}</Panel>
      </PanelGrid>
    </div>
  );
}
