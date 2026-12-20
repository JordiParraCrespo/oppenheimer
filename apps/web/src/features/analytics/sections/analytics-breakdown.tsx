import { Panel, SegmentedControl, SegmentedControlItem } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsBreakdownSkeleton } from '../components/analytics-breakdown-skeleton';
import { useAnalyticsProject } from '../hooks/use-analytics-project';
import { useAnalyticsView } from '../hooks/use-analytics-view';
import { ANALYTICS_GROUPS, type AnalyticsGroup } from '../lib/analytics-search';
import { AnalyticsBreakdownTable } from './analytics-breakdown-table';

/**
 * Where the range went, by project, task or session, one page at a time from
 * the API. The panel and its grouping stay put while a page loads; the rows
 * are a read of their own, so a failure here leaves the figures above.
 */
export function AnalyticsBreakdown({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const { group, setGroup } = useAnalyticsView();
  const { projectId } = useAnalyticsProject();
  return (
    <Panel
      title={t(`analytics.breakdown.${group}`)}
      meta={
        <SegmentedControl
          size="sm"
          value={group}
          onValueChange={(next) => setGroup(next as AnalyticsGroup)}
          aria-label={t('analytics.breakdown.label')}
        >
          {ANALYTICS_GROUPS.map((value) => (
            <SegmentedControlItem key={value} value={value}>
              {t(`analytics.breakdown.${value}`)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      }
    >
      {/* Keyed by what was asked: a failure is kept until Retry, and another pick reads afresh. */}
      <QueryState key={`${projectId ?? 'all'}:${group}`}>
        <QueryState.Pending>
          <AnalyticsBreakdownSkeleton group={group} />
        </QueryState.Pending>
        <QueryState.Error fallback={t('analytics.breakdown.loadFailed')} />
        <QueryState.Data>
          <AnalyticsBreakdownTable locale={locale} />
        </QueryState.Data>
      </QueryState>
    </Panel>
  );
}
