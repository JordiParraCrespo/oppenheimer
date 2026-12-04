import { EmptyState } from '@oppenheimer/design-system-web';
import { ChartColumn } from '@oppenheimer/design-system-web/icons';
import { useSuspenseAnalytics } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatCalendarDay, useLocale } from '@oppenheimer/frontend-web';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { AnalyticsCards } from '../components/analytics-cards';
import { AnalyticsCharts } from '../components/analytics-charts';
import { AnalyticsLists } from '../components/analytics-lists';
import { useAnalyticsQuery } from '../hooks/use-analytics-query';
import { measuredAnything } from '../lib/analytics-view';
import { AnalyticsBreakdown } from './analytics-breakdown';
import { AnalyticsHeader } from './analytics-header';

/**
 * Analytics for the range: the headline cards, time and tokens by day, the
 * models and tools, and where it went by project, task or session.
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
      <AnalyticsHeader meta={<span className="figures">{meta}</span>} />
      <ErrorAlert error={error} fallback={t('analytics.loadFailed')} />
      {measuredAnything(data) ? (
        <>
          <AnalyticsCards data={data} locale={locale} />
          <AnalyticsCharts data={data} locale={locale} />
          <AnalyticsLists data={data} locale={locale} />
          <AnalyticsBreakdown data={data} locale={locale} />
        </>
      ) : (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Media variant="icon">
              <ChartColumn />
            </EmptyState.Media>
            <EmptyState.Title>{t('analytics.empty.title')}</EmptyState.Title>
            <EmptyState.Description>{t('analytics.empty.description')}</EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      )}
    </>
  );
}
