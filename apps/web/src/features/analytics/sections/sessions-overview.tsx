import { Callout, EmptyState, PageHeaderMeta } from '@oppenheimer/design-system-web';
import { Terminal } from '@oppenheimer/design-system-web/icons';
import { useSuspenseSessionAnalytics } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatCalendarDay, useLocale } from '@oppenheimer/frontend-web';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { SessionsCharts } from '../components/sessions-charts';
import { SessionsTiles } from '../components/sessions-tiles';
import { useSessionAnalyticsQuery } from '../hooks/use-session-analytics-query';
import { anySessions } from '../lib/sessions-view';
import { SessionsBreakdown } from './sessions-breakdown';
import { SessionsPlaces } from './sessions-places';

/**
 * The Sessions tab: do the agents work, or wait for you. The headline tiles,
 * the agents' time and your answer times day by day, the starts, where they
 * ran, and the table by session, task or project.
 *
 * Read under Suspense, in the screen's `QueryState`, with the range deferred:
 * a new range renders in the background and the one on screen stays until it
 * answers. A refetch that fails keeps the numbers and says so above them.
 */
export function SessionsOverview() {
  const { t } = useTranslation();
  const locale = useLocale();
  const query = useDeferredValue(useSessionAnalyticsQuery());
  const { data, error } = useSuspenseSessionAnalytics(query);
  const from = formatCalendarDay(data.from, locale);
  const meta =
    data.days.length === 1
      ? t('analytics.periodOneDay', { from })
      : t('analytics.period', {
          from,
          to: formatCalendarDay(data.to, locale),
          days: data.days.length,
        });
  const empty = data.projectId ? 'emptyProject' : 'empty';

  return (
    <>
      <PageHeaderMeta indent={false}>
        <span className="figures">{meta}</span>
      </PageHeaderMeta>
      <ErrorAlert error={error} fallback={t('analytics.sessions.loadFailed')} />
      {data.truncated ? (
        <Callout>{t('analytics.sessions.truncated', { count: data.sessions.length })}</Callout>
      ) : null}
      {anySessions(data) ? (
        <>
          <SessionsTiles data={data} locale={locale} />
          <SessionsCharts data={data} locale={locale} />
          <SessionsPlaces data={data} locale={locale} />
          <SessionsBreakdown data={data} locale={locale} />
        </>
      ) : (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Media variant="icon">
              <Terminal />
            </EmptyState.Media>
            <EmptyState.Title>{t(`analytics.sessions.${empty}.title`)}</EmptyState.Title>
            <EmptyState.Description>
              {t(`analytics.sessions.${empty}.description`)}
            </EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      )}
    </>
  );
}
