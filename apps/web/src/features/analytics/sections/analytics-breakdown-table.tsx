import {
  Button,
  FigureTable,
  FigureTableCell,
  FigureTableLabel,
  FigureTableRow,
} from '@oppenheimer/design-system-web';
import { useProjects, useSuspenseAnalyticsBreakdown } from '@oppenheimer/frontend-consumer/react';
import {
  ErrorAlert,
  formatPoints,
  formatTokens,
  formatUsd,
  formatWorkTime,
} from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { AnalyticsBreakdownHead } from '../components/analytics-breakdown-head';
import { AnalyticsPager } from '../components/analytics-pager';
import { useAnalyticsBreakdownQuery } from '../hooks/use-analytics-breakdown-query';
import { useAnalyticsPage } from '../hooks/use-analytics-page';
import { breakdownPageOf } from '../lib/analytics-page';

/**
 * One page of the breakdown, as the API answered it: each row's attended
 * time, tokens, cost, weekly points and tool calls, and the pager over every
 * row the range counted. The page is deferred, so the one on screen stays
 * while the next loads. A session in two tasks counts in both, so the task
 * rows are not a split of the total.
 */
export function AnalyticsBreakdownTable({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const query = useDeferredValue(useAnalyticsBreakdownQuery());
  const { data, error } = useSuspenseAnalyticsBreakdown(query);
  const { setPage } = useAnalyticsPage();
  // Names in rows: blank until the list answers, unnamed if it never names one.
  const projects = useProjects({
    select: (list) => new Map(list.map((project) => [project.id, project.name])),
  });
  const names = projects.data;
  const none = t('analytics.table.none');
  const { group } = query;

  const failure = (
    <>
      <ErrorAlert error={error} fallback={t('analytics.breakdown.loadFailed')} />
      {group === 'projects' ? (
        <ErrorAlert
          error={projects.error}
          fallback={t('analytics.breakdown.namesFailed')}
          action={
            <Button variant="ghost" size="sm" onClick={() => void projects.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      ) : null}
    </>
  );
  if (!data.rows.length) {
    return (
      <>
        {failure}
        <p className="m-0 text-sm text-fg-muted">{t('analytics.breakdown.noTasks')}</p>
      </>
    );
  }
  return (
    <>
      {failure}
      <FigureTable>
        <AnalyticsBreakdownHead group={group} />
        {data.rows.map((row) => (
          <FigureTableRow key={row.id}>
            <FigureTableLabel>
              {group === 'sessions' ? (
                <Link
                  to="/sessions/$sessionId"
                  params={{ sessionId: row.id }}
                  className="hover:underline"
                >
                  {row.name || t('analytics.breakdown.unnamedSession')}
                </Link>
              ) : group === 'tasks' ? (
                row.name
              ) : (
                names && (names.get(row.id) ?? t('analytics.breakdown.unnamedProject'))
              )}
            </FigureTableLabel>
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
        <AnalyticsPager page={breakdownPageOf(data)} onPage={setPage} />
      </FigureTable>
    </>
  );
}
