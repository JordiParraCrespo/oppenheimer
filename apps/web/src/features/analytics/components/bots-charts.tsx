import {
  BarChart,
  BarList,
  ChartLegend,
  type ChartSeries,
  Panel,
  PanelGrid,
} from '@oppenheimer/design-system-web';
import type { BotAnalytics } from '@oppenheimer/frontend-consumer';
import { formatCalendarDay } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { shareOf } from '../lib/analytics-view';

/** The tones the origins take in the order they are drawn; past five they repeat. */
const TONES = ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5'] as const;

/**
 * Why the bots woke, day by day (your message, a routine, a goal, a channel…),
 * and how their turns ended: completed, cancelled, and failed by reason,
 * each reason with what fixes it.
 */
export function BotsCharts({ data, locale }: { data: BotAnalytics; locale: string }) {
  const { t } = useTranslation();
  const labels = data.days.map((day) => formatCalendarDay(day, locale));
  const series: ChartSeries[] = data.wokeByDay.map((row, i) => ({
    key: row.origin,
    label: t(`analytics.bots.woke.origins.${row.origin}`),
    tone: TONES[i % TONES.length] ?? 'chart-1',
  }));
  const bars = data.days.map((day, i) => ({
    key: day,
    label: labels[i] ?? day,
    values: Object.fromEntries(data.wokeByDay.map((row) => [row.origin, row.turns[i] ?? 0])),
  }));
  const ended = data.endings.reduce((sum, row) => sum + row.turns, 0);

  return (
    <PanelGrid>
      <Panel title={t('analytics.bots.woke.title')} meta={<ChartLegend series={series} />}>
        {series.length ? (
          <>
            <BarChart series={series} data={bars} aria-label={t('analytics.bots.woke.title')} />
            <p className="m-0 text-xs text-fg-muted">{t('analytics.bots.woke.note')}</p>
          </>
        ) : (
          <p className="m-0 text-sm text-fg-muted">{t('analytics.bots.woke.none')}</p>
        )}
      </Panel>
      <Panel title={t('analytics.bots.endings.title')}>
        {ended === 0 ? (
          <p className="m-0 text-sm text-fg-muted">{t('analytics.bots.endings.none')}</p>
        ) : null}
        <BarList
          rows={data.endings.map((row) => ({
            key: `${row.status}:${row.failure ?? ''}`,
            label:
              row.status === 'failed'
                ? t('analytics.bots.endings.failedAs', {
                    reason: t(`analytics.bots.endings.reasons.${row.failure ?? 'other'}`),
                  })
                : t(`analytics.bots.endings.${row.status}`),
            value: t('analytics.bots.endings.turns', { count: row.turns }),
            share: shareOf(row.turns, ended),
            detail:
              row.status === 'failed'
                ? t(`analytics.bots.endings.fixes.${row.failure ?? 'other'}`)
                : undefined,
          }))}
        />
      </Panel>
    </PanelGrid>
  );
}
