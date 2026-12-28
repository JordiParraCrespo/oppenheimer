import {
  FigureTable,
  FigureTableCell,
  FigureTableLabel,
  FigureTableRow,
} from '@oppenheimer/design-system-web';
import { useSuspenseAnalyticsBreakdown } from '@oppenheimer/frontend-consumer/react';
import {
  ErrorAlert,
  formatPoints,
  formatTokens,
  formatUsd,
  formatWorkTime,
  ListPager,
  listPageOf,
  useSearchPage,
} from '@oppenheimer/frontend-web';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { BreakdownRowName } from '../../breakdown-row-name/breakdown-row-name';
import { ProjectNamesFailure } from '../../components/project-names-failure';
import { useProjectNames } from '../../hooks/use-project-names';
import { AnalyticsBreakdownHead } from './analytics-breakdown-head';
import { useAnalyticsBreakdownQuery } from './hooks/use-analytics-breakdown-query';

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
  const { setPage } = useSearchPage();
  const projects = useProjectNames();
  const none = t('analytics.table.none');
  const { group } = query;

  const failure = (
    <>
      <ErrorAlert error={error} fallback={t('analytics.breakdown.loadFailed')} />
      <ProjectNamesFailure group={group} error={projects.error} onRetry={projects.retry} />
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
              <BreakdownRowName
                group={group}
                row={row}
                projectNames={projects.names}
                unnamedSession={t('analytics.breakdown.unnamedSession')}
                unnamedProject={t('analytics.breakdown.unnamedProject')}
              />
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
        <ListPager page={listPageOf(data)} onPage={setPage} />
      </FigureTable>
    </>
  );
}
