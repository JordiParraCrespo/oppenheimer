import { EmptyState, PageHeaderMeta, PageHeaderSep } from '@oppenheimer/design-system-web';
import { ChartColumn } from '@oppenheimer/design-system-web/icons';
import { useSuspenseAnalytics } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatCalendarDay, useLocale } from '@oppenheimer/frontend-web';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { AnalyticsCharts } from '../components/analytics-charts';
import { AnalyticsHero } from '../components/analytics-hero';
import { AnalyticsModels } from '../components/analytics-models';
import { AnalyticsSources } from '../components/analytics-sources';
import { AnalyticsTools } from '../components/analytics-tools';
import { useAnalyticsProjectLabel } from '../hooks/use-analytics-project-label';
import { useAnalyticsQuery } from '../hooks/use-analytics-query';
import { measuredAnything } from '../lib/analytics-view';
import { AnalyticsActivity } from './analytics-activity';
import { AnalyticsBreakdown } from './analytics-breakdown';

/**
 * AI's Overview for the range: the headline figures (sessions and bots
 * together, each split under its tile), the cost by source and the
 * efficiency figures, the last year's activity, the models and the busiest
 * hour, time and tokens by day, the tools, and where it went by project, task
 * or session. A picked project leaves the bots out, and the page says so.
 *
 * Read under Suspense, in the screen's `QueryState`, with the range deferred:
 * a new range renders in the background and the one on screen stays until it
 * answers. A refetch that fails keeps the numbers and says so above them.
 */
export function AnalyticsOverview() {
  const { t } = useTranslation();
  const locale = useLocale();
  const query = useDeferredValue(useAnalyticsQuery());
  const { data, error } = useSuspenseAnalytics(query);
  const inProject = useAnalyticsProjectLabel(query.projectId);
  const measured = measuredAnything(data);
  const from = formatCalendarDay(data.from, locale);
  const meta =
    data.days.length === 1
      ? t('analytics.periodOneDay', { from })
      : t('analytics.period', {
          from,
          to: formatCalendarDay(data.to, locale),
          days: data.days.length,
        });

  return (
    <>
      <PageHeaderMeta indent={false}>
        {inProject ? (
          <>
            <span className="text-fg">{inProject}</span>
            <PageHeaderSep />
          </>
        ) : null}
        <span className="figures">{meta}</span>
      </PageHeaderMeta>
      <ErrorAlert error={error} fallback={t('analytics.loadFailed')} />
      {data.botsLeftOut ? (
        <p className="m-0 text-sm text-fg-muted">{t('analytics.ai.botsLeftOut')}</p>
      ) : null}
      {measured ? (
        <>
          <AnalyticsHero data={data} locale={locale} />
          <AnalyticsSources data={data} locale={locale} />
        </>
      ) : (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Media variant="icon">
              <ChartColumn />
            </EmptyState.Media>
            {/* Empty by the filter is not empty: it says what narrowed it and the way out. */}
            <EmptyState.Title>
              {t(query.projectId ? 'analytics.project.emptyTitle' : 'analytics.empty.title')}
            </EmptyState.Title>
            <EmptyState.Description>
              {t(
                query.projectId
                  ? 'analytics.project.emptyDescription'
                  : 'analytics.empty.description',
              )}
            </EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      )}
      {/* The year has its own read: an empty range does not hide the streaks. */}
      <AnalyticsActivity locale={locale} />
      {measured ? (
        <>
          <AnalyticsModels data={data} locale={locale} />
          <AnalyticsCharts data={data} locale={locale} />
          <AnalyticsTools data={data} />
          <AnalyticsBreakdown data={data} locale={locale} />
        </>
      ) : null}
    </>
  );
}
