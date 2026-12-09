import {
  BarList,
  FigureTable,
  FigureTableCell,
  FigureTableHead,
  FigureTableLabel,
  FigureTableRow,
  Panel,
  PanelGrid,
} from '@oppenheimer/design-system-web';
import type { ToolAnalytics } from '@oppenheimer/frontend-consumer';
import { formatPoints } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsPager } from '../components/analytics-pager';
import { useAnalyticsPage } from '../hooks/use-analytics-page';
import { FAILURE_RATE_MIN_CALLS, failingTools, grownTools, percentOf } from '../lib/ai-figures';
import { pageOf } from '../lib/analytics-page';
import { shareOf, toolLabelOf } from '../lib/analytics-view';

/** How many rows the two ranked lists show. */
const RANKED = 8;

/**
 * The Tools page's lists: the tools that grew or appeared against the range
 * before, the failure rate by tool (only tools with enough calls and a
 * report of their failures), and a table of every tool with its calls, the
 * range before and the share that failed, ten to a page.
 */
export function AiToolLists({ data, locale }: { data: ToolAnalytics; locale: string }) {
  const { t } = useTranslation();
  const { page, setPage } = useAnalyticsPage();
  const number = (value: number) => formatPoints(value, locale, 0);
  const grown = grownTools(data.tools, RANKED);
  const peakGrowth = Math.max(0, ...grown.map((row) => row.calls - row.previousCalls));
  const failing = failingTools(data.tools, RANKED);
  const shown = pageOf(data.tools, page);
  const label = (row: ToolAnalytics['tools'][number]) => (
    <span title={row.tool}>{toolLabelOf(row, t)}</span>
  );

  return (
    <>
      <PanelGrid>
        <Panel title={t('analytics.ai.tools.grewTitle')} meta={t('analytics.ai.tools.grewMeta')}>
          {grown.length ? (
            <BarList
              rows={grown.map((row) => ({
                key: `${row.source}:${row.tool}`,
                label: label(row),
                value: `+${number(row.calls - row.previousCalls)}`,
                share: shareOf(row.calls - row.previousCalls, peakGrowth),
                detail:
                  row.previousCalls === 0
                    ? t('analytics.ai.tools.appeared')
                    : t('analytics.ai.tools.grewFrom', {
                        from: number(row.previousCalls),
                        to: number(row.calls),
                      }),
              }))}
            />
          ) : (
            <p className="m-0 text-sm text-fg-muted">{t('analytics.ai.tools.grewNone')}</p>
          )}
        </Panel>
        <Panel
          title={t('analytics.ai.tools.failuresTitle')}
          meta={t('analytics.ai.tools.failuresMeta', { count: FAILURE_RATE_MIN_CALLS })}
        >
          {failing.length ? (
            <BarList
              rows={failing.map(({ tool, rate }) => ({
                key: `${tool.source}:${tool.tool}`,
                label: label(tool),
                value: t('analytics.ai.percent', { value: percentOf(rate) }),
                share: percentOf(rate),
                detail: t('analytics.ai.tools.failedOf', {
                  errors: number(tool.errors ?? 0),
                  calls: number(tool.measuredCalls),
                }),
              }))}
            />
          ) : (
            <p className="m-0 text-sm text-fg-muted">{t('analytics.ai.tools.failuresNone')}</p>
          )}
        </Panel>
      </PanelGrid>
      <Panel title={t('analytics.ai.tools.tableTitle')} meta={t('analytics.tools.meta')}>
        <FigureTable>
          <FigureTableHead>
            <FigureTableLabel>{t('analytics.table.tool')}</FigureTableLabel>
            <FigureTableCell>{t('analytics.table.calls')}</FigureTableCell>
            <FigureTableCell from="md">{t('analytics.table.before')}</FigureTableCell>
            <FigureTableCell from="lg">{t('analytics.table.failed')}</FigureTableCell>
          </FigureTableHead>
          {shown.rows.map((row) => (
            <FigureTableRow key={`${row.source}:${row.tool}`}>
              <FigureTableLabel>{label(row)}</FigureTableLabel>
              <FigureTableCell>{number(row.calls)}</FigureTableCell>
              <FigureTableCell from="md">{number(row.previousCalls)}</FigureTableCell>
              <FigureTableCell from="lg">
                {row.errors === null
                  ? t('analytics.table.none')
                  : t('analytics.ai.percent', { value: shareOf(row.errors, row.measuredCalls) })}
              </FigureTableCell>
            </FigureTableRow>
          ))}
          <AnalyticsPager page={shown} onPage={setPage} />
        </FigureTable>
      </Panel>
    </>
  );
}
