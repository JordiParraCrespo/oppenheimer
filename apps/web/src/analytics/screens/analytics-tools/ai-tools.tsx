import {
  BarChart,
  ChartLegend,
  type ChartSeries,
  EmptyState,
  KpiGrid,
  Panel,
  PanelGrid,
} from '@oppenheimer/design-system-web';
import { Wrench } from '@oppenheimer/design-system-web/icons';
import { useSuspenseToolAnalytics } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatCalendarDay, formatPoints, useLocale } from '@oppenheimer/frontend-web';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { AiPageMeta } from '../../ai-page-meta/ai-page-meta';
import { AnalyticsTile } from '../../components/analytics-tile';
import { useToolAnalyticsQuery } from '../../hooks/use-tool-analytics-query';
import { percentOf } from '../../lib/ai-figures';
import { shareOf } from '../../lib/analytics-view';
import { calendarBars } from '../../lib/calendar-bars';
import { TOOL_FIGURES as FIGURES, sumByDay } from '../../lib/kpi-figures';
import { AiToolsBreakdown } from '../../tables/ai-tools-breakdown/ai-tools-breakdown';
import { AiToolLists } from './ai-tool-lists';

/**
 * AI's Tools page: what the agents and the bots called, and what failed. The
 * tiles (calls, failed, tools used, new this range), the calls day by day by
 * source, the tools that grew or appeared, the failure rate by tool, the MCP
 * servers, and every tool against the range before. A bot's tools are its
 * own, under no MCP server; a picked project leaves the bots out and says so.
 */
export function AiTools() {
  const { t } = useTranslation();
  const locale = useLocale();
  const query = useDeferredValue(useToolAnalyticsQuery());
  const { data, error } = useSuspenseToolAnalytics(query);
  const { totals } = data;
  const number = (value: number) => formatPoints(value, locale, 0);
  const series: ChartSeries[] = [
    { key: 'sessions', label: t('analytics.ai.source.sessions'), tone: 'chart-1' },
    ...(data.callsByDay.bots
      ? [{ key: 'bots', label: t('analytics.ai.source.bots'), tone: 'chart-2' as const }]
      : []),
  ];
  const bySource: Record<string, readonly number[]> = { sessions: data.callsByDay.sessions };
  if (data.callsByDay.bots) bySource.bots = data.callsByDay.bots;
  const calls = calendarBars(data.days, bySource, locale, (date) =>
    t('analytics.ai.tools.weekOf', { date }),
  );
  const bars = calls.bars;
  const callsTitle = t(
    calls.weekly ? 'analytics.ai.tools.callsTitleWeekly' : 'analytics.ai.tools.callsTitle',
  );
  const { sessions, bots } = data.bySource;

  return (
    <>
      <AiPageMeta
        from={data.from}
        to={data.to}
        days={data.days.length}
        projectId={query.projectId}
      />
      <ErrorAlert error={error} fallback={t('analytics.ai.tools.loadFailed')} />
      {data.botsLeftOut ? (
        <p className="m-0 text-sm text-fg-muted">{t('analytics.ai.botsLeftOut')}</p>
      ) : null}
      {totals.calls === 0 ? (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Media variant="icon">
              <Wrench />
            </EmptyState.Media>
            <EmptyState.Title>
              {t(
                query.projectId ? 'analytics.project.emptyTitle' : 'analytics.ai.tools.emptyTitle',
              )}
            </EmptyState.Title>
            <EmptyState.Description>
              {t(
                query.projectId
                  ? 'analytics.project.emptyDescription'
                  : 'analytics.ai.tools.emptyDescription',
              )}
            </EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      ) : (
        <>
          <KpiGrid>
            <AnalyticsTile
              figure={FIGURES.calls}
              value={number(totals.calls)}
              unit={t('analytics.kpi.total')}
              series={sumByDay(data.days.length, [
                data.callsByDay.sessions,
                data.callsByDay.bots ?? [],
              ])}
              detail={
                bots
                  ? t('analytics.ai.split', {
                      sessions: number(sessions.calls),
                      bots: number(bots.calls),
                    })
                  : undefined
              }
            />
            <AnalyticsTile
              figure={FIGURES.failed}
              unit={totals.errors === null ? undefined : t('analytics.kpi.total')}
              series={totals.errors === null ? undefined : data.errorsByDay}
              value={
                totals.errors === null
                  ? t('analytics.ai.tools.failedUnknown')
                  : number(totals.errors)
              }
              detail={
                totals.errors === null
                  ? t('analytics.ai.tools.failedUnknownDetail')
                  : t(
                      totals.measuredCalls < totals.calls
                        ? 'analytics.ai.tools.failedRateReported'
                        : 'analytics.ai.tools.failedRate',
                      {
                        rate: percentOf(
                          totals.measuredCalls ? totals.errors / totals.measuredCalls : 0,
                        ),
                        calls: number(totals.measuredCalls),
                      },
                    )
              }
            />
            <AnalyticsTile figure={FIGURES.used} value={number(totals.tools)} />
            <AnalyticsTile
              figure={FIGURES.newTools}
              value={number(totals.newTools)}
              detail={t('analytics.ai.tools.against', {
                from: formatCalendarDay(data.previousFrom, locale),
                to: formatCalendarDay(data.previousTo, locale),
              })}
            />
          </KpiGrid>
          <PanelGrid>
            <Panel title={callsTitle} meta={<ChartLegend series={series} />}>
              <BarChart series={series} data={bars} format={number} aria-label={callsTitle} />
            </Panel>
            <Panel
              title={t('analytics.ai.tools.serversTitle')}
              meta={t('analytics.ai.tools.serversMeta')}
            >
              {data.servers.length ? (
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                  {data.servers.map((server) => (
                    <li key={server.server} className="flex min-w-0 items-baseline gap-2 text-sm">
                      <span className="truncate text-fg">{server.server}</span>
                      <span className="text-xs text-fg-subtle">
                        {t('analytics.ai.tools.serverTools', { count: server.tools })}
                      </span>
                      <span className="figures ml-auto text-xs text-fg-muted">
                        {t('analytics.ai.tools.serverCalls', {
                          calls: number(server.calls),
                          share: shareOf(server.calls, totals.calls),
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-sm text-fg-muted">{t('analytics.ai.tools.serversNone')}</p>
              )}
            </Panel>
          </PanelGrid>
          <AiToolLists data={data} locale={locale} />
          <AiToolsBreakdown locale={locale} />
        </>
      )}
    </>
  );
}
