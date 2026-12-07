import {
  BarChart,
  BarList,
  ChartLegend,
  type ChartSeries,
  Panel,
} from '@oppenheimer/design-system-web';
import type { BotAnalytics, BotAnalyticsAutomation } from '@oppenheimer/frontend-consumer';
import { formatCalendarDay, formatPoints } from '@oppenheimer/frontend-web';
import { Link as RouterLink } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { shareOf } from '../lib/analytics-view';

/**
 * Every automation's runs per day, dispatched, skipped and failed, then each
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
  const bars = data.days.map((day, i) => ({
    key: day,
    label: formatCalendarDay(day, locale),
    values: {
      dispatched: data.runsByDay.dispatched[i] ?? 0,
      skipped: data.runsByDay.skipped[i] ?? 0,
      failed: data.runsByDay.failed[i] ?? 0,
    },
  }));
  const count = (value: number) => formatPoints(value, locale, 0);
  const runsOf = (row: BotAnalyticsAutomation) => row.dispatched + row.skipped + row.failed;
  const all = data.automations.reduce((sum, row) => sum + runsOf(row), 0);
  const label = (row: BotAnalyticsAutomation) => {
    const target = (
      <span className="truncate text-fg-muted">
        {row.deleted
          ? t('analytics.bots.runs.deleted')
          : t(`analytics.bots.runs.${row.target === 'bot' ? 'botTarget' : 'sessionTarget'}`)}
      </span>
    );
    const name = row.deleted ? (
      <span className="truncate">{row.name}</span>
    ) : row.target === 'bot' && row.botId ? (
      <RouterLink
        to="/bots/$botId/settings/routines"
        params={{ botId: row.botId }}
        className="truncate hover:underline"
      >
        {row.name}
      </RouterLink>
    ) : (
      <RouterLink
        to="/automations/$automationId"
        params={{ automationId: row.automationId }}
        className="truncate hover:underline"
      >
        {row.name}
      </RouterLink>
    );
    return (
      <span className="flex min-w-0 items-baseline gap-2">
        {name}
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
