'use client';

import * as React from 'react';

import { linePath, monotonePath, runsOf } from '../internal/chart-paths';
import { type DataTone, TONE_STROKE } from '../internal/data-tone';
import { cn } from '../lib/utils';

/** Room above the peak and under the floor, in plot units, so the stroke and a lone dot are not cut. */
const SPARK_INSET = 8;

/**
 * Sparkline — a figure's shape over its range, beside the figure (a KPI
 * tile). Decorative: the figure beside it is the reading, so it is hidden
 * from assistive technology and answers no pointer. The floor is 0 (or the
 * lowest value, when one is negative), so a quiet range reads as low rather
 * than stretched to fill the box; every value 0 is a flat line on the floor.
 * A `null` is a day nothing measured: the line stops and starts again, and a
 * value with a gap on both sides, or a range of one value, is a dot. Nothing
 * at all measured draws nothing.
 */
function Sparkline({
  values,
  tone = 'chart-1',
  className,
}: {
  /** One value per day, oldest first; `null` where nothing was measured. */
  values: readonly (number | null)[];
  tone?: DataTone;
  className?: string;
}) {
  const fade = `spark-${React.useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const known = values.filter((v): v is number => v !== null);
  if (known.length === 0) return null;
  const floor = Math.min(0, ...known);
  const span = Math.max(...known) - floor;
  const x = (i: number) => (values.length < 2 ? 50 : (i / (values.length - 1)) * 100);
  const y = (v: number) => (span === 0 ? 100 - SPARK_INSET : 100 - SPARK_INSET - ((v - floor) / span) * (100 - 2 * SPARK_INSET));
  const runs = runsOf(
    values.map((value, i) => ({ label: String(i), values: { v: value } })),
    'v',
    (i, v) => [x(i), y(v)] as const,
  );
  return (
    <svg
      data-slot="sparkline"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden
      className={cn('block h-10 w-full overflow-visible', className)}
    >
      <defs>
        <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={TONE_STROKE[tone]} stopOpacity={0.28} />
          <stop offset="1" stopColor={TONE_STROKE[tone]} stopOpacity={0} />
        </linearGradient>
      </defs>
      {runs.map((at) => {
        const first = at[0];
        const last = at[at.length - 1];
        if (!first || !last) return null;
        if (at.length === 1) {
          return (
            <path
              key={first[0]}
              d={linePath(at)}
              stroke={TONE_STROKE[tone]}
              strokeWidth={5}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          );
        }
        const line = monotonePath(at);
        return (
          <React.Fragment key={first[0]}>
            <path d={`${line} L${last[0]} 100 L${first[0]} 100 Z`} fill={`url(#${fade})`} />
            <path
              d={line}
              fill="none"
              stroke={TONE_STROKE[tone]}
              strokeWidth={1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </React.Fragment>
        );
      })}
    </svg>
  );
}

export { Sparkline };
