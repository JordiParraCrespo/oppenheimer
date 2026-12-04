import {
  AreaChart,
  ChartLegend,
  type ChartSeries,
  Panel,
  PanelGrid,
} from '@oppenheimer/design-system-web';
import type { Analytics } from '@oppenheimer/frontend-consumer';
import {
  formatCalendarDay,
  formatTokens,
  formatWorkTime,
  niceTicks,
  peakOf,
  weeklyPoints,
} from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { modelSeriesOf } from '../lib/analytics-view';

const MODEL_TONES = ['chart-1', 'chart-2', 'chart-3', 'muted'] as const;
const HOUR = 3600;

/** Hours on the time chart's axis, so its ticks fall on whole hours. */
const toHours = (seconds: readonly number[]) => seconds.map((value) => value / HOUR);

/**
 * The range day by day: your attended and open time, and the agents' tokens
 * by model (the three with the most, then the rest as one line).
 */
export function AnalyticsCharts({ data, locale }: { data: Analytics; locale: string }) {
  const { t } = useTranslation();
  const labels = data.days.map((day) => formatCalendarDay(day, locale));
  const timeSeries: ChartSeries[] = [
    { key: 'attended', label: t('analytics.time.attended'), tone: 'chart-1' },
    { key: 'open', label: t('analytics.time.open'), tone: 'chart-2' },
  ];
  const time = { attended: toHours(data.attendedByDay), open: toHours(data.openByDay) };
  const lines = modelSeriesOf(data.models, MODEL_TONES.length - 1);
  const modelSeries: ChartSeries[] = lines.map((line, index) => ({
    key: line.key,
    label: line.model ?? t('analytics.tokens.otherModels'),
    tone: MODEL_TONES[index] ?? 'muted',
  }));
  const tokens = Object.fromEntries(lines.map((line) => [line.key, line.byDay]));

  return (
    <PanelGrid>
      <Panel title={t('analytics.time.title')} meta={<ChartLegend series={timeSeries} />}>
        <AreaChart
          series={timeSeries}
          points={weeklyPoints(labels, time)}
          ticks={niceTicks(peakOf(time))}
          format={(hours) => formatWorkTime(hours * HOUR, locale)}
          aria-label={t('analytics.time.title')}
        />
      </Panel>
      <Panel title={t('analytics.tokens.title')} meta={<ChartLegend series={modelSeries} />}>
        <span className="text-xs text-fg-muted">{t('analytics.tokens.meta')}</span>
        <AreaChart
          series={modelSeries}
          points={weeklyPoints(labels, tokens)}
          ticks={niceTicks(peakOf(tokens))}
          format={(value) => formatTokens(value, locale)}
          aria-label={t('analytics.tokens.title')}
        />
      </Panel>
    </PanelGrid>
  );
}
