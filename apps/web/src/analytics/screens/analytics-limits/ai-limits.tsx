import { EmptyState, KpiGrid, PanelGrid } from '@oppenheimer/design-system-web';
import { Gauge } from '@oppenheimer/design-system-web/icons';
import type { LimitPace } from '@oppenheimer/frontend-consumer';
import { useSuspenseHosts, useSuspenseLimitAnalytics } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatPoints, useLocale } from '@oppenheimer/frontend-web';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { AiPageMeta } from '../../ai-page-meta/ai-page-meta';
import { AnalyticsTile } from '../../components/analytics-tile';
import { useAnalyticsProject } from '../../hooks/use-analytics-project';
import { useAnalyticsRange } from '../../hooks/use-analytics-view';
import { useLimitAnalyticsQuery } from '../../hooks/use-tool-analytics-query';
import { tightestPace } from '../../lib/ai-figures';
import { LIMIT_FIGURES as FIGURES } from '../../lib/kpi-figures';
import { agentLabelOf } from '../../lib/sessions-view';
import { AiLimitWindow } from './ai-limit-window';
import { formatInstant } from './lib/ai-limits';

/**
 * AI's Limits page: the plan's weekly and 5-hour windows as the sessions'
 * agents reported them. The tiles (the week used, its pace, the day it runs
 * out at that pace, the windows that reached 100%), each window's curve over
 * the range with its resets, and a row per account. A bot's readings are not
 * kept and a window is an account's, not a project's, so the page says it
 * counts the sessions alone and ignores a picked project. Not measured is
 * never drawn as a pace that lasts.
 */
export function AiLimits() {
  const { t } = useTranslation();
  const locale = useLocale();
  const query = useDeferredValue(useLimitAnalyticsQuery());
  const { projectId } = useAnalyticsProject();
  const { data, error } = useSuspenseLimitAnalytics(query);
  // A refetch that fails is not drawn here: the names it last read stay.
  const hosts = useSuspenseHosts((rows) => new Map(rows.map((host) => [host.id, host.name]))).data;
  const accountOf = (row: { agent: string; hostId: string }) =>
    t('analytics.ai.limits.account', {
      agent: agentLabelOf(row.agent),
      host: hosts.get(row.hostId) ?? t('analytics.ai.limits.removedHost'),
    });
  const thisYear = Number(useAnalyticsRange().today.slice(0, 4));
  const at = (ms: number) => formatInstant(ms, locale, thisYear);
  const pace = tightestPace(data.pace);
  const weekly = data.series.filter((row) => row.window === 'seven_day');
  const fiveHour = data.series.filter((row) => row.window === 'five_hour');
  const count = (rows: typeof weekly, pick: 'windows' | 'windowsFull') =>
    rows.reduce((sum, row) => sum + row[pick], 0);
  const gapOf = (row: LimitPace | undefined) =>
    t(`analytics.ai.limits.gap.${row?.gap ?? 'noReading'}`);
  const several = data.pace.length > 1;
  // The week's curve of the account the tiles speak for, a gap where it reported nothing.
  const paceCurve =
    pace?.usedPercent == null
      ? undefined
      : weekly.find((row) => row.hostId === pace.hostId && row.agent === pace.agent)?.values;

  return (
    <>
      <AiPageMeta from={data.from} to={data.to} days={data.days.length} projectId={undefined} />
      <ErrorAlert error={error} fallback={t('analytics.ai.limits.loadFailed')} />
      <p className="m-0 text-sm text-fg-muted">
        {t('analytics.ai.limits.sessionsOnly')}
        {projectId ? ` ${t('analytics.ai.limits.noProject')}` : ''}
      </p>
      {data.series.length === 0 ? (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Media variant="icon">
              <Gauge />
            </EmptyState.Media>
            <EmptyState.Title>{t('analytics.ai.limits.emptyTitle')}</EmptyState.Title>
            <EmptyState.Description>
              {t('analytics.ai.limits.emptyDescription')}
            </EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      ) : (
        <>
          <KpiGrid>
            <AnalyticsTile
              figure={FIGURES.weekUsed}
              series={paceCurve}
              value={
                pace?.usedPercent == null
                  ? t('analytics.cards.planUnknown')
                  : t('analytics.ai.percent', { value: formatPoints(pace.usedPercent, locale, 0) })
              }
              detail={
                pace?.observedAt == null
                  ? undefined
                  : [
                      several ? accountOf(pace) : null,
                      t('analytics.ai.limits.asOf', { date: at(pace.observedAt) }),
                    ]
                      .filter(Boolean)
                      .join(' · ')
              }
            />
            <AnalyticsTile
              figure={FIGURES.pace}
              value={
                pace?.perDay == null
                  ? t('analytics.ai.efficiency.notMeasured')
                  : t('analytics.ai.limits.perDay', { points: formatPoints(pace.perDay, locale) })
              }
              detail={
                pace?.perDay == null
                  ? pace?.status === 'ranOut'
                    ? undefined
                    : gapOf(pace)
                  : t('analytics.ai.limits.paceDetail', {
                      points: formatPoints(pace.perDay, locale),
                      value: formatPoints(pace.projectedPercent ?? 0, locale, 0),
                      date: at(pace.resetsAt ?? 0),
                    })
              }
            />
            <AnalyticsTile
              figure={FIGURES.runsOut}
              value={
                pace?.status === 'runsOut' && pace.runsOutAt !== null
                  ? at(pace.runsOutAt)
                  : pace?.status === 'ranOut'
                    ? t('analytics.ai.limits.ranOut')
                    : pace?.status === 'doesNotRunOut'
                      ? t('analytics.ai.limits.notThisWeek')
                      : t('analytics.ai.efficiency.notMeasured')
              }
              detail={
                pace?.status === 'ranOut' && pace.runsOutAt !== null
                  ? t('analytics.ai.limits.ranOutAt', { date: at(pace.runsOutAt) })
                  : pace?.status === 'runsOut'
                    ? t('analytics.ai.limits.runsOutDetail')
                    : pace?.status === 'doesNotRunOut'
                      ? t('analytics.ai.limits.doesNotRunOut')
                      : pace?.status === 'ranOut'
                        ? undefined
                        : gapOf(pace)
              }
            />
            <AnalyticsTile
              figure={FIGURES.windowsFull}
              value={
                weekly.length
                  ? t('analytics.ai.limits.fullOf', {
                      full: count(weekly, 'windowsFull'),
                      windows: count(weekly, 'windows'),
                    })
                  : t('analytics.cards.planUnknown')
              }
              detail={
                fiveHour.length
                  ? t('analytics.ai.limits.fiveHourFull', {
                      full: count(fiveHour, 'windowsFull'),
                      windows: count(fiveHour, 'windows'),
                    })
                  : undefined
              }
            />
          </KpiGrid>
          <PanelGrid>
            <AiLimitWindow
              title={t('analytics.ai.limits.weeklyTitle')}
              rows={weekly}
              buckets={data.buckets}
              accountOf={accountOf}
              at={at}
              oneDay={data.days.length === 1}
              locale={locale}
            />
            <AiLimitWindow
              title={t('analytics.ai.limits.fiveHourTitle')}
              rows={fiveHour}
              buckets={data.buckets}
              accountOf={accountOf}
              at={at}
              oneDay={data.days.length === 1}
              locale={locale}
            />
          </PanelGrid>
        </>
      )}
    </>
  );
}
