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
  formatPoints,
  formatTokens,
  formatUsd,
  niceTicks,
  peakOf,
  weeklyPoints,
} from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { cacheHitRate, percentOf, tokensPerMessage } from '../../lib/ai-figures';
import { AnalyticsFigure } from './analytics-figure';

/**
 * Where the spend came from and whether it was spent well: the cost per day
 * by source (the sessions' agents, the bots), and the efficiency figures, the
 * cache hit rate (cache reads as a share of input) and the tokens a session's
 * model response read and wrote. A bot's chat message is a different unit
 * from a session's model response, so it stands beside them, never in them.
 * A figure with nothing to measure says so; with the bots left out by a
 * project, their figures say so instead of reading 0.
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
  const notMeasured = t('analytics.ai.efficiency.notMeasured');
  const rate = (share: number | null) =>
    share === null ? notMeasured : t('analytics.ai.percent', { value: percentOf(share) });
  const perMessage = tokensPerMessage(sessions);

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
      <Panel title={t('analytics.ai.efficiency.title')}>
        <dl className="m-0 grid grid-cols-1 gap-5 sm:grid-cols-3">
          <AnalyticsFigure
            label={t('analytics.ai.efficiency.cacheHit')}
            value={rate(cacheHitRate(sessions, bots))}
            detail={
              bots
                ? t('analytics.ai.split', {
                    sessions: rate(cacheHitRate(sessions)),
                    bots: rate(cacheHitRate(bots)),
                  })
                : t('analytics.ai.efficiency.cacheHitDetail')
            }
          />
          <AnalyticsFigure
            label={t('analytics.ai.efficiency.perMessage')}
            value={perMessage === null ? notMeasured : formatTokens(perMessage, locale)}
            detail={t('analytics.ai.efficiency.perMessageDetail')}
          />
          <AnalyticsFigure
            label={t('analytics.ai.efficiency.botMessages')}
            value={bots ? formatPoints(bots.messages, locale, 0) : t('analytics.ai.leftOut')}
            detail={t('analytics.ai.efficiency.botMessagesDetail')}
          />
        </dl>
      </Panel>
    </PanelGrid>
  );
}
