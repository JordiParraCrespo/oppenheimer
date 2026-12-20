import { Button, EmptyState, PageHeaderMeta } from '@oppenheimer/design-system-web';
import { CircleCheck } from '@oppenheimer/design-system-web/icons';
import { useSuspenseWorkAnalytics } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatCalendarDay, useLocale } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { WorkCharts } from '../components/work-charts';
import { WorkPlanPanels } from '../components/work-plan-panels';
import { WorkTiles } from '../components/work-tiles';
import { useWorkAnalyticsQuery } from '../hooks/use-work-analytics-query';
import { isWorkEmpty } from '../lib/work-analytics';
import { WorkBreakdown } from './work-breakdown';
import { WorkMilestones } from './work-milestones';

/**
 * Analytics' Work tab over the range: the headline tiles, throughput and
 * where tasks wait, the open milestones and the To do list, then the range
 * by project or milestone, every row opening Plan filtered to it.
 *
 * Read under Suspense, in the screen's `QueryState`, with the range deferred:
 * a new range renders in the background and the one on screen stays until it
 * answers. A refetch that fails keeps the numbers and says so above them.
 */
export function WorkAnalyticsOverview() {
  const { t } = useTranslation();
  const locale = useLocale();
  const query = useDeferredValue(useWorkAnalyticsQuery());
  const { data, error } = useSuspenseWorkAnalytics(query);
  const from = formatCalendarDay(data.from, locale);
  const meta =
    data.days.length === 1
      ? from
      : t('analytics.work.period', { from, to: formatCalendarDay(data.to, locale) });

  return (
    <>
      <PageHeaderMeta indent={false}>
        <span className="figures">{meta}</span>
      </PageHeaderMeta>
      <ErrorAlert error={error} fallback={t('analytics.work.loadFailed')} />
      {isWorkEmpty(data) ? (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Media variant="icon">
              <CircleCheck />
            </EmptyState.Media>
            <EmptyState.Title>{t('analytics.work.empty.title')}</EmptyState.Title>
            <EmptyState.Description>
              {t(
                query.projectId
                  ? 'analytics.work.empty.projectDescription'
                  : 'analytics.work.empty.description',
              )}
            </EmptyState.Description>
          </EmptyState.Header>
          <EmptyState.Content>
            {query.projectId ? (
              <Button
                variant="secondary"
                nativeButton={false}
                render={
                  <Link
                    to="/analytics/work"
                    search={(previous: Record<string, unknown>) => ({
                      ...previous,
                      project: undefined,
                    })}
                  />
                }
              >
                {t('analytics.work.empty.allProjects')}
              </Button>
            ) : (
              <Button variant="secondary" nativeButton={false} render={<Link to="/plan" />}>
                {t('analytics.work.empty.openPlan')}
              </Button>
            )}
          </EmptyState.Content>
        </EmptyState>
      ) : (
        <>
          <WorkTiles data={data} locale={locale} />
          <WorkCharts data={data} locale={locale} />
          <WorkPlanPanels
            data={data}
            locale={locale}
            milestones={<WorkMilestones locale={locale} />}
          />
          <WorkBreakdown data={data} locale={locale} />
        </>
      )}
    </>
  );
}
