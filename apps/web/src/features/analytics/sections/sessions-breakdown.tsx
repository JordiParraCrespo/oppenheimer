import { Panel, SegmentedControl, SegmentedControlItem } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { SessionsBreakdownSkeleton } from '../components/sessions-breakdown-skeleton';
import { useAnalyticsProject } from '../hooks/use-analytics-project';
import { useSessionsGroup } from '../hooks/use-analytics-view';
import { SESSIONS_GROUPS, type SessionsGroup } from '../lib/analytics-search';
import { SessionsBreakdownTable } from './sessions-breakdown-table';

/**
 * The range by session, task or project, waited on you first, one page at a
 * time from the API. The panel and its grouping stay put while a page loads;
 * the rows are a read of their own, so a failure here leaves the figures above.
 */
export function SessionsBreakdown({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const { group, setGroup } = useSessionsGroup();
  const { projectId } = useAnalyticsProject();
  return (
    <Panel
      title={t(`analytics.sessions.breakdown.${group}`)}
      meta={
        <SegmentedControl
          size="sm"
          value={group}
          onValueChange={(next) => setGroup(next as SessionsGroup)}
          aria-label={t('analytics.sessions.breakdown.label')}
        >
          {SESSIONS_GROUPS.map((value) => (
            <SegmentedControlItem key={value} value={value}>
              {t(`analytics.sessions.breakdown.${value}`)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      }
    >
      {/* Keyed by what was asked: a failure is kept until Retry, and another pick reads afresh. */}
      <QueryState key={`${projectId ?? 'all'}:${group}`}>
        <QueryState.Pending>
          <SessionsBreakdownSkeleton group={group} />
        </QueryState.Pending>
        <QueryState.Error fallback={t('analytics.sessions.breakdown.loadFailed')} />
        <QueryState.Data>
          <SessionsBreakdownTable locale={locale} />
        </QueryState.Data>
      </QueryState>
    </Panel>
  );
}
