import {
  AreaChart,
  ChartLegend,
  type ChartSeries,
  EmptyState,
  KpiGrid,
  LineChart,
  Panel,
  PanelGrid,
} from '@oppenheimer/design-system-web';
import { Cpu } from '@oppenheimer/design-system-web/icons';
import { cacheHitRate } from '@oppenheimer/frontend-consumer';
import { useSuspenseAnalytics } from '@oppenheimer/frontend-consumer/react';
import {
  ErrorAlert,
  formatCalendarDay,
  formatPoints,
  formatTokens,
  formatUsd,
  modelSeriesOf,
  niceTicks,
  peakOf,
  shareOf,
  useLocale,
  weeklyPoints,
} from '@oppenheimer/frontend-web';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { AiPageMeta } from '../../ai-page-meta/ai-page-meta';
import { AnalyticsTile } from '../../components/analytics-tile';
import { useAnalyticsQuery } from '../../hooks/use-analytics-query';
import { gapPoints, percentOf } from '../../lib/ai-figures';
import { MODEL_FIGURES as FIGURES } from '../../lib/kpi-figures';
import { AiModelTable } from './ai-model-table';

/**
 * AI's Models page: which models did the work and what each cost. The tiles
 * (models used, the busiest, the cost, the cache hit rate), each model's
 * tokens and cost day by day, its cache hit rate day by day, and a row per
 * model with who ran it, sessions and bots apart. The same read as the
 * Overview, so switching between them asks for nothing new.
 */
export function AiModels() {
  const { t } = useTranslation();
  const locale = useLocale();
  const query = useDeferredValue(useAnalyticsQuery());
  const { data, error } = useSuspenseAnalytics(query);
  const { models } = data;
  const labels = data.days.map((day) => formatCalendarDay(day, locale));
  const lines = (pick: (row: (typeof models)[number]) => readonly number[]) =>
    modelSeriesOf(models.map((row) => ({ model: row.model, values: pick(row) })));
  const chartOf = (pick: (row: (typeof models)[number]) => readonly number[]) => {
    const drawn = lines(pick);
    const series: ChartSeries[] = drawn.map((line) => ({
      key: line.key,
      label: line.model ?? t('analytics.tokens.otherModels'),
      tone: line.tone,
    }));
    return { series, values: Object.fromEntries(drawn.map((line) => [line.key, line.values])) };
  };
  const tokens = chartOf((row) => row.tokensByDay);
  const cost = chartOf((row) => row.costByDay);
  // The rate is a share, not a volume: the busiest models drawn alone, never summed into a rest.
  const rated = models.slice(0, 3).map((row, i) => ({
    key: String(i),
    label: row.model,
    tone: (['chart-1', 'chart-2', 'chart-3'] as const)[i] ?? 'chart-1',
    values: row.cacheHitByDay.map((share) => (share === null ? null : percentOf(share))),
  }));
  const rates = Object.fromEntries(rated.map((line) => [line.key, line.values]));
  const hit = cacheHitRate(data.bySource.sessions, data.bySource.bots);
  const top = models[0];

  return (
    <>
      <AiPageMeta
        from={data.from}
        to={data.to}
        days={data.days.length}
        projectId={query.projectId}
      />
      <ErrorAlert error={error} fallback={t('analytics.ai.models.loadFailed')} />
      {data.botsLeftOut ? (
        <p className="m-0 text-sm text-fg-muted">{t('analytics.ai.botsLeftOut')}</p>
      ) : null}
      {top === undefined ? (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Media variant="icon">
              <Cpu />
            </EmptyState.Media>
            <EmptyState.Title>
              {t(
                query.projectId ? 'analytics.project.emptyTitle' : 'analytics.ai.models.emptyTitle',
              )}
            </EmptyState.Title>
            <EmptyState.Description>
              {t(
                query.projectId
                  ? 'analytics.project.emptyDescription'
                  : 'analytics.ai.models.emptyDescription',
              )}
            </EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      ) : (
        <>
          <KpiGrid>
            <AnalyticsTile figure={FIGURES.used} value={formatPoints(models.length, locale, 0)} />
            <AnalyticsTile
              figure={FIGURES.top}
              value={<span title={top.model}>{top.model}</span>}
              series={top.tokensByDay}
              detail={t('analytics.ai.models.topDetail', {
                share: shareOf(top.tokens, data.totals.tokens),
              })}
            />
            <AnalyticsTile
              figure={FIGURES.cost}
              value={
                data.totals.costUsd === null
                  ? t('analytics.cards.costNone')
                  : formatUsd(data.totals.costUsd, locale)
              }
              unit={data.totals.costUsd === null ? undefined : t('analytics.kpi.total')}
              series={data.totals.costUsd === null ? undefined : data.costByDay}
            />
            <AnalyticsTile
              figure={FIGURES.cacheHit}
              value={
                hit === null
                  ? t('analytics.ai.efficiency.notMeasured')
                  : t('analytics.ai.percent', { value: percentOf(hit) })
              }
              detail={t('analytics.ai.efficiency.cacheHitDetail')}
            />
          </KpiGrid>
          <PanelGrid>
            <Panel title={t('analytics.ai.models.tokensTitle')} meta={t('analytics.tokens.meta')}>
              <ChartLegend series={tokens.series} />
              <AreaChart
                series={tokens.series}
                points={weeklyPoints(labels, tokens.values)}
                ticks={niceTicks(peakOf(tokens.values))}
                format={(value) => formatTokens(value, locale)}
                aria-label={t('analytics.ai.models.tokensTitle')}
              />
            </Panel>
            <Panel
              title={t('analytics.ai.models.costTitle')}
              meta={t('analytics.ai.models.costMeta')}
            >
              <ChartLegend series={cost.series} />
              <AreaChart
                series={cost.series}
                points={weeklyPoints(labels, cost.values)}
                ticks={niceTicks(peakOf(cost.values))}
                format={(value) => formatUsd(value, locale)}
                aria-label={t('analytics.ai.models.costTitle')}
              />
            </Panel>
          </PanelGrid>
          <Panel
            title={t('analytics.ai.models.cacheTitle')}
            meta={t('analytics.ai.models.cacheMeta')}
          >
            <ChartLegend series={rated} />
            <LineChart
              series={rated}
              points={gapPoints(labels, rates)}
              ticks={[0, 25, 50, 75, 100]}
              format={(value) => t('analytics.ai.percent', { value: Math.round(value) })}
              from={labels[0]}
              to={labels[labels.length - 1]}
              aria-label={t('analytics.ai.models.cacheTitle')}
            />
          </Panel>
          <AiModelTable data={data} locale={locale} />
        </>
      )}
    </>
  );
}
