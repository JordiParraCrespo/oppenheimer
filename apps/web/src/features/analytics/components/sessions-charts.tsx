import {
  AgentMark,
  AreaChart,
  BarChart,
  ChartLegend,
  ChartRow,
  type ChartSeries,
  Panel,
  PanelGrid,
} from '@oppenheimer/design-system-web';
import type { SessionAnalytics } from '@oppenheimer/frontend-consumer';
import {
  formatCalendarDay,
  formatClockHour,
  formatWorkTime,
  niceTicks,
  peakOf,
  weeklyPoints,
} from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { agentLabelOf, formatWait, waitingMinutes } from '../lib/sessions-view';

const HOUR = 3600;
const ORIGINS = ['person', 'automation', 'review', 'bot'] as const;
const ORIGIN_TONE = {
  person: 'chart-1',
  automation: 'chart-2',
  review: 'chart-3',
  bot: 'chart-4',
} as const;

/**
 * The range day by day: the agents' working, waiting-on-you and idle hours;
 * how long you took to answer (median and p75) and the hour you are slowest;
 * and the starts by who started them, with the failed ones, and by agent.
 */
export function SessionsCharts({ data, locale }: { data: SessionAnalytics; locale: string }) {
  const { t } = useTranslation();
  const labels = data.days.map((day) => formatCalendarDay(day, locale));

  const timeSeries: ChartSeries[] = [
    { key: 'working', label: t('analytics.sessions.time.working'), tone: 'chart-1' },
    { key: 'blocked', label: t('analytics.sessions.time.blocked'), tone: 'warning' },
    { key: 'idle', label: t('analytics.sessions.time.idle'), tone: 'muted' },
  ];
  const time = {
    working: data.workingByDay.map((value) => value / HOUR),
    blocked: data.blockedByDay.map((value) => value / HOUR),
    idle: data.idleByDay.map((value) => value / HOUR),
  };

  const waitSeries: ChartSeries[] = [
    { key: 'median', label: t('analytics.sessions.waiting.median'), tone: 'warning' },
    { key: 'p75', label: t('analytics.sessions.waiting.p75'), tone: 'chart-3' },
  ];
  const minutes = waitingMinutes(data);
  const slowest = data.slowestHour;

  const startSeries: ChartSeries[] = [
    ...ORIGINS.map((origin) => ({
      key: origin,
      label: t(`analytics.sessions.starts.${origin}`),
      tone: ORIGIN_TONE[origin],
    })),
    { key: 'failed', label: t('analytics.sessions.starts.failed'), tone: 'danger' },
  ];
  const bars = (values: Record<string, readonly number[]>) =>
    data.days.map((day, i) => ({
      key: day,
      label: labels[i] ?? day,
      values: Object.fromEntries(Object.entries(values).map(([key, list]) => [key, list[i] ?? 0])),
    }));

  return (
    <>
      <PanelGrid>
        <Panel
          title={t('analytics.sessions.time.title')}
          meta={<ChartLegend series={timeSeries} />}
        >
          <AreaChart
            series={timeSeries}
            points={weeklyPoints(labels, time)}
            ticks={niceTicks(peakOf(time))}
            format={(hours) => formatWorkTime(hours * HOUR, locale)}
            aria-label={t('analytics.sessions.time.title')}
          />
        </Panel>
        <Panel
          title={t('analytics.sessions.waiting.title')}
          meta={<ChartLegend series={waitSeries} />}
        >
          <BarChart
            series={waitSeries}
            data={bars(minutes)}
            format={(value) =>
              value > 0 ? formatWait(value * 60, locale) : t('analytics.sessions.waiting.none')
            }
            readout={
              slowest
                ? t('analytics.sessions.waiting.slowest', {
                    hour: formatClockHour(slowest.hour, locale),
                    value: formatWait(slowest.medianSeconds, locale),
                    count: slowest.answers,
                  })
                : t('analytics.sessions.waiting.slowestNone')
            }
            aria-label={t('analytics.sessions.waiting.title')}
          />
          <p className="m-0 text-xs text-fg-muted">{t('analytics.sessions.waiting.note')}</p>
        </Panel>
      </PanelGrid>
      <Panel
        title={t('analytics.sessions.starts.title')}
        meta={<ChartLegend series={startSeries} />}
      >
        <BarChart
          series={startSeries}
          data={bars(data.startsByDay)}
          aria-label={t('analytics.sessions.starts.title')}
        />
        {data.agents.length ? (
          <div className="flex flex-col">
            {data.agents.map((row) => (
              <ChartRow
                key={row.agent}
                label={
                  <span className="flex items-center gap-2">
                    <AgentMark agent={row.agent} />
                    {agentLabelOf(row.agent)}
                  </span>
                }
                value={t('analytics.sessions.starts.agentDetail', {
                  started: row.started,
                  failed: row.failed,
                })}
              />
            ))}
          </div>
        ) : null}
      </Panel>
    </>
  );
}
