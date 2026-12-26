import { ChartLegend, type ChartSeries, LineChart, Panel } from '@oppenheimer/design-system-web';
import type { LimitSeries } from '@oppenheimer/frontend-consumer';
import { Duration } from '@oppenheimer/shared/time';
import { useTranslation } from 'react-i18next';
import { gapPoints } from '../lib/ai-figures';
import { formatAxisInstant } from '../lib/ai-limits';

const TONES = ['chart-1', 'chart-2', 'chart-3'] as const;

const DAY_MS = Duration.days(1).toMilliseconds();

/** How many resets the line under a curve names before it only counts them. */
const NAMED_RESETS = 3;

/**
 * One plan window over the range, a line per account (the three that reach
 * highest): its use in percent, each drop to 0 a reset, and under it each
 * account's resets, how many windows reached 100%, and from when it is
 * measured. Before an account's first reading and after now nothing is
 * drawn: a drop to 0 is a reset, so a 0 there would read as one.
 */
export function AiLimitWindow({
  title,
  rows,
  buckets,
  accountOf,
  at,
  oneDay,
  locale,
}: {
  title: string;
  rows: readonly LimitSeries[];
  buckets: readonly number[];
  accountOf: (row: LimitSeries) => string;
  /** An instant in a note under the chart ("Dec 8, 4 PM"). */
  at: (ms: number) => string;
  /** Whether the range is one day, so the axis reads hours. */
  oneDay: boolean;
  locale: string;
}) {
  const { t } = useTranslation();
  const axis = (ms: number) => formatAxisInstant(ms, locale, oneDay);
  // A bucket of a day or more is a day; a shorter one in a longer range needs its hour too.
  const daily = (buckets[1] ?? 0) - (buckets[0] ?? 0) >= DAY_MS;
  const pointLabel = oneDay || daily ? axis : at;
  const drawn = [...rows]
    .sort((a, b) => Math.max(0, ...b.values.map(Number)) - Math.max(0, ...a.values.map(Number)))
    .slice(0, TONES.length);
  const series: ChartSeries[] = drawn.map((row, i) => ({
    key: String(i),
    label: accountOf(row),
    tone: TONES[i] ?? 'chart-1',
  }));
  const points = gapPoints(
    buckets.map(pointLabel),
    Object.fromEntries(drawn.map((row, i) => [String(i), row.values])),
  );
  const peak = Math.max(100, ...drawn.flatMap((row) => row.values.map(Number)));
  const ticks = [0, 1, 2, 3, 4].map((step) => (step * Math.ceil(peak / 100) * 100) / 4);

  return (
    <Panel title={title} meta={t('analytics.ai.limits.curveMeta')}>
      {drawn.length ? (
        <>
          <ChartLegend series={series} />
          <LineChart
            series={series}
            points={points}
            ticks={ticks}
            format={(value) => t('analytics.ai.percent', { value: Math.round(value) })}
            from={buckets[0] === undefined ? undefined : axis(buckets[0])}
            to={buckets.length ? axis(buckets[buckets.length - 1] as number) : undefined}
            aria-label={title}
          />
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-xs text-fg-muted">
            {drawn.map((row) => (
              <li key={`${row.hostId}:${row.agent}`}>
                {[
                  drawn.length > 1 ? accountOf(row) : null,
                  row.resets.length === 0
                    ? t('analytics.ai.limits.resetsNone')
                    : row.resets.length <= NAMED_RESETS
                      ? t('analytics.ai.limits.resetsAt', {
                          count: row.resets.length,
                          dates: row.resets.map(at).join(', '),
                        })
                      : t('analytics.ai.limits.resets', { count: row.resets.length }),
                  t('analytics.ai.limits.fullOfWindows', {
                    full: row.windowsFull,
                    count: row.windows,
                  }),
                  row.measuredFrom !== null && row.measuredFrom > (buckets[0] ?? 0)
                    ? t('analytics.ai.limits.measuredFrom', { date: at(row.measuredFrom) })
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="m-0 text-sm text-fg-muted">{t('analytics.ai.limits.windowNone')}</p>
      )}
    </Panel>
  );
}
