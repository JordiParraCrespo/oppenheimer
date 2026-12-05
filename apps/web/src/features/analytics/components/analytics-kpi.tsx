import { cn } from '@oppenheimer/design-system-web';
import type { ReactNode } from 'react';

/** The dot beside a tile's label, in the tone of the line under it. */
const TONE_DOT = {
  'chart-1': 'bg-chart-1',
  'chart-2': 'bg-chart-2',
  'chart-3': 'bg-chart-3',
  'chart-4': 'bg-chart-4',
} as const;

/**
 * One of the headline's four tiles: its label with a dot in its tone, the
 * change against the range before as a badge, the figure large, a line on
 * what it means, and its run over the range across the foot (`chart`).
 */
export function AnalyticsKpi({
  tone,
  label,
  value,
  change,
  changeLabel,
  detail,
  chart,
}: {
  tone: keyof typeof TONE_DOT;
  label: string;
  value: ReactNode;
  /** A `StatChange`; nothing to compare with draws no badge. */
  change?: ReactNode;
  /** What the change is against, for the badge's title. */
  changeLabel: string;
  detail?: ReactNode;
  chart: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border-subtle bg-card">
      <div className="flex flex-col gap-2.5 px-5 pt-4.5">
        <div className="flex min-h-6 items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2 text-sm text-fg-muted">
            <span aria-hidden className={cn('size-2 shrink-0 rounded-pill', TONE_DOT[tone])} />
            <span className="truncate">{label}</span>
          </span>
          <span
            title={changeLabel}
            className="shrink-0 rounded-pill bg-hover-surface px-2 py-0.5 empty:hidden"
          >
            {change}
          </span>
        </div>
        <span className="figures text-[36px] leading-none font-medium tracking-[-0.024em] text-fg">
          {value}
        </span>
        <span className="min-h-8 text-xs text-fg-muted">{detail}</span>
      </div>
      <div className="mt-auto pt-1">{chart}</div>
    </div>
  );
}
