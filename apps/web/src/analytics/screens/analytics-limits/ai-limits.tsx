import { EmptyState, PanelGrid } from '@oppenheimer/design-system-web';
import { Gauge } from '@oppenheimer/design-system-web/icons';
import { tightestPace } from '@oppenheimer/frontend-consumer';
import { useSuspenseHosts, useSuspenseLimitAnalytics } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, useLocale } from '@oppenheimer/frontend-web';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { AiPageMeta } from '../../ai-page-meta/ai-page-meta';
import { useAnalyticsProject } from '../../hooks/use-analytics-project';
import { useAnalyticsRange } from '../../hooks/use-analytics-view';
import { useLimitAnalyticsQuery } from '../../hooks/use-tool-analytics-query';
import { agentLabelOf } from '../../lib/sessions-view';
import { AiLimitTiles } from './ai-limit-tiles';
import { AiLimitWindow } from './ai-limit-window';
import { formatInstant } from './lib/ai-limits';

/**
 * AI's Limits page: the plan's weekly and 5-hour windows as the sessions'
 * agents reported them: the tiles (`AiLimitTiles`), then each window's curve
 * over the range with its resets, a line per account. A bot's readings are not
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
          <AiLimitTiles
            pace={pace}
            account={pace && data.pace.length > 1 ? accountOf(pace) : null}
            weekly={weekly}
            fiveHour={fiveHour}
            at={at}
            locale={locale}
          />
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
