import {
  FigureTable,
  FigureTableCell,
  FigureTableHead,
  FigureTableLabel,
  FigureTableRow,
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
import { breakdownRows } from '../lib/analytics-view';

interface Row extends AnalyticsTotals {
  key: string;
  label: ReactNode;
  sessions: number;
}

/** The table's first column, named for what a row is. */
const GROUP_LABEL = { sessions: 'session', tasks: 'task', projects: 'project' } as const;

/**
 * Where the range went, by project, task or session: a table of each row's
 * attended time, tokens, cost, weekly points and tool calls, most attended
 * first, ten rows to a page. The figures that matter less give way first on a
 * narrow page. A session in two tasks counts in both, so the task rows are
 * not a split of the total.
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
  const shown = pageOf(rows, page);
  const none = t('analytics.table.none');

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
        <FigureTable>
          <FigureTableHead>
            <FigureTableLabel>{t(`analytics.table.${GROUP_LABEL[group]}`)}</FigureTableLabel>
            {group === 'sessions' ? null : (
              <FigureTableCell from="lg">{t('analytics.table.sessions')}</FigureTableCell>
            )}
            <FigureTableCell>{t('analytics.table.attended')}</FigureTableCell>
            <FigureTableCell>{t('analytics.table.tokens')}</FigureTableCell>
            <FigureTableCell from="xl">{t('analytics.table.cost')}</FigureTableCell>
            <FigureTableCell from="2xl">{t('analytics.table.weekly')}</FigureTableCell>
            <FigureTableCell from="2xl">{t('analytics.table.toolCalls')}</FigureTableCell>
          </FigureTableHead>
          {shown.rows.map((row) => (
            <FigureTableRow key={row.key}>
              <FigureTableLabel>{row.label}</FigureTableLabel>
              {group === 'sessions' ? null : (
                <FigureTableCell from="lg">{formatPoints(row.sessions, locale, 0)}</FigureTableCell>
              )}
              <FigureTableCell>{formatWorkTime(row.attendedSeconds, locale)}</FigureTableCell>
              <FigureTableCell>{formatTokens(row.tokens, locale)}</FigureTableCell>
              <FigureTableCell from="xl">
                {row.costUsd === null ? none : formatUsd(row.costUsd, locale)}
              </FigureTableCell>
              <FigureTableCell from="2xl">
                {row.sevenDayPercent === null ? none : formatPoints(row.sevenDayPercent, locale, 2)}
              </FigureTableCell>
              <FigureTableCell from="2xl">{formatPoints(row.toolCalls, locale, 0)}</FigureTableCell>
            </FigureTableRow>
          ))}
          <AnalyticsPager page={shown} onPage={setPage} />
        </FigureTable>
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
