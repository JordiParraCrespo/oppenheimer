import {
  BarChart,
  type BarDatum,
  ChartLegend,
  type ChartSeries,
  Panel,
  PanelGrid,
} from '@oppenheimer/design-system-web';
import type { WorkAnalytics } from '@oppenheimer/frontend-consumer';
import { formatCalendarDay, formatShortDuration } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { calendarAxis, throughputBars } from '../lib/work-analytics';

const HOUR_MS = 3_600_000;

/**
 * Throughput, created and completed by you and by agents, a bar a day (a
 * week past a fortnight); and where tasks wait, the median time in To do, Doing
 * and Review by the week a task left the column.
 */
export function WorkCharts({ data, locale }: { data: WorkAnalytics; locale: string }) {
  const { t } = useTranslation();
  const day = (iso: string) => formatCalendarDay(iso, locale);

  const flow: ChartSeries[] = [
    { key: 'created', label: t('analytics.work.throughput.created'), tone: 'chart-2' },
    { key: 'byYou', label: t('analytics.work.throughput.byYou'), tone: 'chart-1' },
    { key: 'byAgents', label: t('analytics.work.throughput.byAgents'), tone: 'chart-3' },
  ];
  const { weekly, bars } = throughputBars(data);
  const flowAxis = calendarAxis(
    bars.map((bar) => bar.start),
    locale,
  );
  const flowData: BarDatum[] = bars.map((bar, i) => ({
    key: bar.start,
    ...flowAxis[i],
    readoutLabel: weekly
      ? t('analytics.work.throughput.weekOf', { date: day(bar.start) })
      : day(bar.start),
    values: bar.values,
  }));

  const stages: ChartSeries[] = [
    { key: 'todo', label: t('analytics.work.stages.todo'), tone: 'chart-2' },
    { key: 'doing', label: t('analytics.work.stages.doing'), tone: 'chart-1' },
    { key: 'review', label: t('analytics.work.stages.review'), tone: 'chart-4' },
  ];
  const waited = data.stages.some((week) => week.moves > 0);
  const stageAxis = calendarAxis(
    data.stages.map((week) => week.weekStart),
    locale,
  );
  const stageData: BarDatum[] = data.stages.map((week, i) => ({
    key: week.weekStart,
    ...stageAxis[i],
    readoutLabel: t('analytics.work.throughput.weekOf', { date: day(week.weekStart) }),
    values: { todo: week.todo ?? 0, doing: week.doing ?? 0, review: week.review ?? 0 },
  }));

  return (
    <PanelGrid>
      <Panel
        title={t('analytics.work.throughput.title')}
        meta={t(weekly ? 'analytics.work.throughput.perWeek' : 'analytics.work.throughput.perDay')}
      >
        <ChartLegend series={flow} />
        <BarChart series={flow} data={flowData} aria-label={t('analytics.work.throughput.title')} />
      </Panel>
      <Panel title={t('analytics.work.stages.title')} meta={t('analytics.work.stages.meta')}>
        {waited ? (
          <>
            <ChartLegend series={stages} />
            <BarChart
              series={stages}
              data={stageData}
              format={(hours) =>
                hours > 0 ? formatShortDuration(hours * HOUR_MS, t, 'wait') : '—'
              }
              aria-label={t('analytics.work.stages.title')}
            />
          </>
        ) : (
          <p className="m-0 text-sm text-fg-muted">{t('analytics.work.stages.none')}</p>
        )}
      </Panel>
    </PanelGrid>
  );
}
