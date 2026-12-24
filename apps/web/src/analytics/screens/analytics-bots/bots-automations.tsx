import {
  BarChart,
  BarList,
  ChartLegend,
  type ChartSeries,
  Panel,
} from '@oppenheimer/design-system-web';
import type { BotAnalytics, BotAnalyticsAutomation } from '@oppenheimer/frontend-consumer';
import { formatPoints } from '@oppenheimer/frontend-web';
import { Link as RouterLink } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { shareOf } from '../../lib/analytics-view';
import { calendarBars } from '../../lib/calendar-bars';

/**
 * Every automation's runs by day (by week past a fortnight), dispatched, skipped and failed, then each
 * automation with why its runs were skipped. A bot's routine opens the bot's
 * routines; a session's automation opens itself; a deleted one opens nothing.
 */
export function BotsAutomations({ data, locale }: { data: BotAnalytics; locale: string }) {
  const { t } = useTranslation();
  const series: ChartSeries[] = [
    { key: 'dispatched', label: t('analytics.bots.runs.dispatched'), tone: 'chart-1' },
    { key: 'skipped', label: t('analytics.bots.runs.skipped'), tone: 'muted' },
    { key: 'failed', label: t('analytics.bots.runs.failed'), tone: 'danger' },
  ];
  const { bars } = calendarBars(data.days, data.runsByDay, locale, (date) =>
    t('analytics.bots.weekOf', { date }),
  );
  const count = (value: number) => formatPoints(value, locale, 0);
  const runsOf = (row: BotAnalyticsAutomation) => row.dispatched + row.skipped + row.failed;
  const all = data.automations.reduce((sum, row) => sum + runsOf(row), 0);
  function nameOf(row: BotAnalyticsAutomation) {
    if (row.deleted) return <span className="truncate">{row.name}</span>;
    if (row.target === 'bot' && row.botId) {
      return (
        <RouterLink
          to="/bots/$botId/settings/routines"
          params={{ botId: row.botId }}
          className="truncate hover:underline"
        >
          {row.name}
        </RouterLink>
      );
    }
    return (
      <RouterLink
        to="/automations/$automationId"
        params={{ automationId: row.automationId }}
        className="truncate hover:underline"
      >
        {row.name}
      </RouterLink>
    );
  }
  const label = (row: BotAnalyticsAutomation) => {
    const target = (
      <span className="truncate text-fg-muted">
        {row.deleted
          ? t('analytics.bots.runs.deleted')
          : t(`analytics.bots.runs.${row.target === 'bot' ? 'botTarget' : 'sessionTarget'}`)}
      </span>
    );
    return (
      <span className="flex min-w-0 items-baseline gap-2">
        {nameOf(row)}
        {target}
      </span>
    );
  };
  const detail = (row: BotAnalyticsAutomation) =>
    [
      t('analytics.bots.runs.detail', {
        dispatched: count(row.dispatched),
        skipped: count(row.skipped),
        failed: count(row.failed),
      }),
      ...row.skips.map((skip) =>
        t('analytics.bots.runs.skipCount', {
          reason: t(`analytics.bots.runs.skips.${skip.reason}`),
          count: skip.runs,
        }),
      ),
    ].join(' · ');

  return (
    <Panel title={t('analytics.bots.runs.title')} meta={<ChartLegend series={series} />}>
      {data.automations.length ? (
        <>
          <BarChart series={series} data={bars} aria-label={t('analytics.bots.runs.title')} />
          <BarList
            rows={data.automations.map((row) => ({
              key: row.automationId,
              label: label(row),
              value: count(runsOf(row)),
              share: shareOf(runsOf(row), all),
              detail: detail(row),
            }))}
          />
          <p className="m-0 text-xs text-fg-muted">{t('analytics.bots.runs.note')}</p>
        </>
      ) : (
        <p className="m-0 text-sm text-fg-muted">{t('analytics.bots.runs.none')}</p>
      )}
    </Panel>
  );
}
