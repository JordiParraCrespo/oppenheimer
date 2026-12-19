import {
  Button,
  FigureTable,
  FigureTableCell,
  FigureTableLabel,
  FigureTableRow,
} from '@oppenheimer/design-system-web';
import {
  useProjects,
  useSuspenseSessionAnalyticsBreakdown,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatPoints, formatUsd, formatWorkTime } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { AnalyticsPager } from '../components/analytics-pager';
import { SessionsBreakdownHead } from '../components/sessions-breakdown-head';
import { useAnalyticsPage } from '../hooks/use-analytics-page';
import { useSessionAnalyticsBreakdownQuery } from '../hooks/use-session-analytics-breakdown-query';
import { breakdownPageOf } from '../lib/analytics-page';

/**
 * One page of the Sessions tab's table, as the API answered it: how long each
 * row waited on you, worked, stayed open, had your attention, what it cost,
 * its restarts and the pull requests it followed, and the pager over every
 * row the range counted. The page is deferred, so the one on screen stays
 * while the next loads. A session row opens the session. A session in two
 * tasks counts in both, so task rows are not a split of the whole.
 */
export function SessionsBreakdownTable({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const query = useDeferredValue(useSessionAnalyticsBreakdownQuery());
  const { data, error } = useSuspenseSessionAnalyticsBreakdown(query);
  const { setPage } = useAnalyticsPage();
  // Names in rows: blank until the list answers, unnamed if it never names one.
  const projects = useProjects({
    select: (list) => new Map(list.map((project) => [project.id, project.name])),
  });
  const names = projects.data;
  const { group } = query;
  const time = (seconds: number | null) =>
    seconds === null ? t('analytics.table.none') : formatWorkTime(seconds, locale);
  const count = (value: number) => formatPoints(value, locale, 0);

  const failure = (
    <>
      <ErrorAlert error={error} fallback={t('analytics.sessions.breakdown.loadFailed')} />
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
        <p className="m-0 text-sm text-fg-muted">{t('analytics.sessions.breakdown.noTasks')}</p>
      </>
    );
  }
  return (
    <>
      {failure}
      <FigureTable>
        <SessionsBreakdownHead group={group} />
        {data.rows.map((row) => (
          <FigureTableRow key={row.id}>
            <FigureTableLabel>
              {group === 'sessions' ? (
                <Link
                  to="/sessions/$sessionId"
                  params={{ sessionId: row.id }}
                  className="hover:underline"
                >
                  {row.name || t('analytics.sessions.breakdown.unnamedSession')}
                </Link>
              ) : group === 'tasks' ? (
                row.name
              ) : (
                names && (names.get(row.id) ?? t('analytics.sessions.breakdown.unnamedProject'))
              )}
            </FigureTableLabel>
            {group === 'sessions' ? null : (
              <FigureTableCell from="lg">{count(row.sessions)}</FigureTableCell>
            )}
            <FigureTableCell>{time(row.blockedSeconds)}</FigureTableCell>
            <FigureTableCell>{time(row.workingSeconds)}</FigureTableCell>
            <FigureTableCell from="xl">
              {formatWorkTime(row.durationSeconds, locale)}
            </FigureTableCell>
            <FigureTableCell from="2xl">
              {formatWorkTime(row.attendedSeconds, locale)}
            </FigureTableCell>
            <FigureTableCell from="2xl">
              {row.costUsd === null ? t('analytics.table.none') : formatUsd(row.costUsd, locale)}
            </FigureTableCell>
            <FigureTableCell from="4xl">{count(row.restarts)}</FigureTableCell>
            <FigureTableCell from="4xl">{count(row.pullsFollowed)}</FigureTableCell>
          </FigureTableRow>
        ))}
        <AnalyticsPager page={breakdownPageOf(data)} onPage={setPage} />
      </FigureTable>
    </>
  );
}
