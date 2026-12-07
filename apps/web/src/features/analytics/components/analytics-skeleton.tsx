import { Panel, PanelGrid, Skeleton } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsKpi } from './analytics-kpi';

/** A rising and falling line's points, as heights: a shape, not data. */
const POINTS = ['h-[40%]', 'h-[55%]', 'h-[35%]', 'h-[60%]', 'h-[45%]', 'h-[70%]', 'h-[50%]'];

const FIGURES = [
  'analytics.cards.attended',
  'analytics.cards.tokens',
  'analytics.cards.cost',
  'analytics.cards.sevenDay',
  'analytics.cards.open',
  'analytics.cards.messages',
  'analytics.cards.tools',
  'analytics.cards.fiveHour',
] as const;

/**
 * Analytics before the range answers, in the order it lands: the headline's
 * tiles with their labels, the cost by source and the efficiency panels, then
 * the Activity panel, the models' share and
 * hour panels and the two charts' panels with their titles, so no heading
 * moves when it lands.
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
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {FIGURES.map((key) => (
          <AnalyticsKpi
            key={key}
            label={t(key)}
            value={<Skeleton shape="sm" className="inline-block h-6 w-24 align-middle" />}
          />
        ))}
      </div>
      <PanelGrid>
        <Panel title={t('analytics.ai.bySource.title')}>{chart}</Panel>
        <Panel title={t('analytics.ai.efficiency.title')}>
          {/* A block stands in here: the three figures are one shape until they land. */}
          <Skeleton shape="sm" className="h-20 w-full opacity-60" />
        </Panel>
      </PanelGrid>
      <Panel title={t('analytics.activity.title')}>
        {/* A block stands in here: the year's grid and week bars are one shape, as tall as they will be. */}
        <Skeleton shape="sm" className="h-56 w-full opacity-60" />
      </Panel>
      <PanelGrid>
        <Panel title={t('analytics.models.share')}>
          {/* A block stands in here: the ring and its legend are one shape until the models land. */}
          <Skeleton shape="sm" className="h-36 w-full opacity-60" />
        </Panel>
        <Panel title={t('analytics.hours.title')}>
          {/* A block stands in here: the dial is one shape until the hours land. */}
          <Skeleton shape="sm" className="h-36 w-full opacity-60" />
        </Panel>
      </PanelGrid>
      <PanelGrid>
        <Panel title={t('analytics.time.title')}>{chart}</Panel>
        <Panel title={t('analytics.tokens.title')}>{chart}</Panel>
      </PanelGrid>
    </div>
  );
}
