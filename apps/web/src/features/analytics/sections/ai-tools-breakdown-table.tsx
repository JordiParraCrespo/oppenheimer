import {
  FigureTable,
  FigureTableCell,
  FigureTableLabel,
  FigureTableRow,
} from '@oppenheimer/design-system-web';
import { useSuspenseToolAnalyticsBreakdown } from '@oppenheimer/frontend-consumer/react';
import {
  ErrorAlert,
  formatPoints,
  ListPager,
  listPageOf,
  useSearchPage,
} from '@oppenheimer/frontend-web';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { ToolsBreakdownHead } from '../components/tools-breakdown-head';
import { useToolAnalyticsBreakdownQuery } from '../hooks/use-tool-analytics-breakdown-query';
import { shareOf, toolLabelOf } from '../lib/analytics-view';

/**
 * One page of every tool the range called, as the API answered it: its calls,
 * its calls in the range before and the share of its reported calls that
 * failed, and the pager over every tool. The page is deferred, so the one on
 * screen stays while the next loads.
 */
export function AiToolsBreakdownTable({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const query = useDeferredValue(useToolAnalyticsBreakdownQuery());
  const { data, error } = useSuspenseToolAnalyticsBreakdown(query);
  const { setPage } = useSearchPage();
  const number = (value: number) => formatPoints(value, locale, 0);

  const failure = <ErrorAlert error={error} fallback={t('analytics.ai.tools.tableLoadFailed')} />;
  if (!data.rows.length) {
    return (
      <>
        {failure}
        <p className="m-0 text-sm text-fg-muted">{t('analytics.tools.none')}</p>
      </>
    );
  }
  return (
    <>
      {failure}
      <FigureTable>
        <ToolsBreakdownHead />
        {data.rows.map((row) => (
          <FigureTableRow key={`${row.source}:${row.tool}`}>
            <FigureTableLabel>
              <span title={row.tool}>{toolLabelOf(row, t)}</span>
            </FigureTableLabel>
            <FigureTableCell>{number(row.calls)}</FigureTableCell>
            <FigureTableCell from="md">{number(row.previousCalls)}</FigureTableCell>
            <FigureTableCell from="lg">
              {row.errors === null
                ? t('analytics.table.none')
                : t('analytics.ai.percent', { value: shareOf(row.errors, row.measuredCalls) })}
            </FigureTableCell>
          </FigureTableRow>
        ))}
        <ListPager page={listPageOf(data)} onPage={setPage} />
      </FigureTable>
    </>
  );
}
