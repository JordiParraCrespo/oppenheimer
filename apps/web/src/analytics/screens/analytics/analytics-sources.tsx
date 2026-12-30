import {
  AreaChart,
  ChartLegend,
  type ChartSeries,
  Panel,
  PanelGrid,
} from '@oppenheimer/design-system-web';
import type { Analytics } from '@oppenheimer/frontend-consumer';
import {
  formatCalendarDay,
  formatUsd,
  niceTicks,
  peakOf,
  weeklyPoints,
} from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsEfficiency } from './analytics-efficiency';

/**
 * Where the spend came from and whether it was spent well: the cost per day
 * by source (the sessions' agents, the bots), beside the efficiency figures.
 */
export function AnalyticsSources({ data, locale }: { data: Analytics; locale: string }) {
  const { t } = useTranslation();
  const { sessions, bots } = data.bySource;
  const labels = data.days.map((day) => formatCalendarDay(day, locale));
  const series: ChartSeries[] = [
    { key: 'sessions', label: t('analytics.ai.source.sessions'), tone: 'chart-1' },
    ...(bots
      ? [{ key: 'bots', label: t('analytics.ai.source.bots'), tone: 'chart-2' as const }]
      : []),
  ];
  const cost = { sessions: sessions.costByDay, ...(bots ? { bots: bots.costByDay } : {}) };

  return (
    <PanelGrid>
      <Panel
        title={t('analytics.ai.bySource.title')}
        meta={bots ? <ChartLegend series={series} /> : undefined}
      >
        <AreaChart
          series={series}
          points={weeklyPoints(labels, cost)}
          ticks={niceTicks(peakOf(cost))}
          format={(value) => formatUsd(value, locale)}
          aria-label={t('analytics.ai.bySource.title')}
        />
      </Panel>
      <AnalyticsEfficiency sessions={sessions} bots={bots} locale={locale} />
    </PanelGrid>
  );
}
