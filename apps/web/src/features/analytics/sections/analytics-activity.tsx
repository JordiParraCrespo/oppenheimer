import { Panel, Skeleton } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsFigure } from '../components/analytics-figure';
import { useAnalyticsProject } from '../hooks/use-analytics-project';
import { AnalyticsActivityYear } from './analytics-activity-year';

/**
 * The last 52 weeks whatever the range: tokens day by day as a grid of dots,
 * the longest and the current run of active days, how many days were active,
 * and each week's tokens as a bar. A read of its own, so the range above
 * draws without waiting for a year, and a failure here leaves the rest.
 */
export function AnalyticsActivity({ locale }: { locale: string }) {
  const { t } = useTranslation();
  // Keyed by project: a failure is kept until Retry, and another pick should read.
  const { projectId } = useAnalyticsProject();
  return (
    <QueryState key={projectId ?? 'all'}>
      <QueryState.Pending>
        <Panel title={t('analytics.activity.title')}>
          <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(min(100%,140px),1fr))] gap-6">
            {(['longest', 'current', 'activeDays'] as const).map((key) => (
              <AnalyticsFigure
                key={key}
                size="lg"
                label={t(`analytics.activity.${key}`)}
                value={<Skeleton shape="sm" className="inline-block h-6 w-20" />}
              />
            ))}
          </dl>
          {/* A block stands in here: the dot grid and the week bars are each one shape, as tall as they will be. */}
          <Skeleton shape="sm" className="h-32 w-full opacity-60" />
          <Skeleton shape="sm" className="h-24 w-full opacity-40" />
        </Panel>
      </QueryState.Pending>
      <QueryState.Error fallback={t('analytics.activity.loadFailed')} />
      <QueryState.Data>
        <AnalyticsActivityYear locale={locale} />
      </QueryState.Data>
    </QueryState>
  );
}
