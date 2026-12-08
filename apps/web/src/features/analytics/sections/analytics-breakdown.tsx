import {
  BarList,
  Panel,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import type { Analytics, AnalyticsTotals } from '@oppenheimer/frontend-consumer';
import { useSuspenseProjects } from '@oppenheimer/frontend-consumer/react';
import { formatPoints, formatTokens, formatUsd, formatWorkTime } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AnalyticsPager } from '../components/analytics-pager';
import { useAnalyticsPage } from '../hooks/use-analytics-page';
import { useAnalyticsView } from '../hooks/use-analytics-view';
import { pageOf } from '../lib/analytics-page';
import { ANALYTICS_GROUPS, type AnalyticsGroup } from '../lib/analytics-search';
import { breakdownRows, shareOf } from '../lib/analytics-view';

interface Row extends AnalyticsTotals {
  key: string;
  label: ReactNode;
  sessions: number;
}

/**
 * Where the range went, by project, task or session: attended time first,
 * then each row's tokens, cost, weekly share and tool calls, ten rows to a
 * page. A session in two tasks counts in both, so the task rows are not a
 * split of the total.
 */
export function AnalyticsBreakdown({ data, locale }: { data: Analytics; locale: string }) {
  const { t } = useTranslation();
  const { group, setGroup } = useAnalyticsView();
  const { page, setPage } = useAnalyticsPage();
  // A refetch that fails is not drawn here: the names it last read stay, and a
  // project it never read reads as unnamed.
  const names = useSuspenseProjects(
    (projects) => new Map(projects.map((project) => [project.id, project.name])),
  ).data;

  const rows: Row[] = breakdownRows(group, data, {
    project: (id) => names.get(id) ?? t('analytics.breakdown.unnamedProject'),
    session: (id, name) => (
      <Link to="/sessions/$sessionId" params={{ sessionId: id }} className="hover:underline">
        {name || t('analytics.breakdown.unnamedSession')}
      </Link>
    ),
  });
  const attended = rows.reduce((sum, row) => sum + row.attendedSeconds, 0);
  const shown = pageOf(rows, page);
  const detail = (row: Row) =>
    t('analytics.breakdown.detail', {
      tokens: formatTokens(row.tokens, locale),
      cost: row.costUsd === null ? t('analytics.models.noPrice') : formatUsd(row.costUsd, locale),
      plan:
        row.sevenDayPercent === null
          ? t('analytics.breakdown.planUnknown')
          : t('analytics.breakdown.planShare', {
              points: formatPoints(row.sevenDayPercent, locale, 2),
            }),
      calls: row.toolCalls,
    });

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
      {rows.length ? (
        <>
          <BarList
            rows={shown.rows.map((row) => ({
              key: row.key,
              label: row.label,
              value: formatWorkTime(row.attendedSeconds, locale),
              share: shareOf(row.attendedSeconds, attended),
              detail:
                group === 'sessions'
                  ? detail(row)
                  : `${t('analytics.breakdown.sessionCount', { count: row.sessions })} · ${detail(row)}`,
            }))}
          />
          <AnalyticsPager page={shown} onPage={setPage} />
        </>
      ) : (
        <p className="m-0 text-sm text-fg-muted">{t('analytics.breakdown.noTasks')}</p>
      )}
      {group === 'sessions' && data.sessionsTruncated ? (
        <p className="m-0 text-xs text-fg-muted">
          {t('analytics.breakdown.truncated', { count: data.sessions.length })}
        </p>
      ) : null}
    </Panel>
  );
}
