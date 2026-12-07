import type * as React from 'react';

import { cn } from '../lib/utils';
import { Card } from './card';
import { Sparkline } from './charts';
import { Skeleton } from './skeleton';

/**
 * The figures an analytics page leads with, one tile each.
 *
 * - `KpiTile`: a `Card` headed by a small icon and the label in the tile's
 *   accent, then the figure in the mono figure type with a short muted unit
 *   beside it ("total", "median") or a caption above it, a `Sparkline` of the
 *   figure's values over the range on its right, and the detail line under
 *   it. Where the tile is too narrow for both (two tiles a row on a phone),
 *   the sparkline drops under the figure rather than squeezing it.
 * - `KpiTileSkeleton`: the same tile before its figure lands, its icon and
 *   label written, so nothing moves when it does.
 * - `KpiGrid`: the tiles' grid, two a row, four from `lg`.
 *
 * The accent names the figure's `family`, one chart tone each, the same on
 * every page: `time` blue (durations), `outcome` teal (what came of the work),
 * `activity` violet (counts of things done), `spend` green (tokens and
 * cost), `limit` amber (the plan's windows). The label is drawn in the
 * tone's ink, taken toward the text in light so it still reads at 14px.
 * A figure nothing measured says so in the figure's place and takes no
 * sparkline: the caller leaves `series` out.
 */

type KpiFamily = 'time' | 'outcome' | 'activity' | 'spend' | 'limit';

const FAMILY_TONE = {
  time: 'chart-1',
  outcome: 'chart-2',
  activity: 'chart-3',
  spend: 'chart-4',
  limit: 'chart-5',
} as const satisfies Record<KpiFamily, string>;

const FAMILY_INK: Record<KpiFamily, string> = {
  time: 'text-chart-1-ink',
  outcome: 'text-chart-2-ink',
  activity: 'text-chart-3-ink',
  spend: 'text-chart-4-ink',
  limit: 'text-chart-5-ink',
};

function KpiHead({ family, icon, label }: { family: KpiFamily; icon?: React.ReactNode; label: React.ReactNode }) {
  return (
    <span className={cn('flex min-w-0 items-start gap-1.5 text-sm font-medium break-words', FAMILY_INK[family])}>
      {icon ? (
        <span aria-hidden className="flex h-5 shrink-0 items-center [&_svg]:size-4">
          {icon}
        </span>
      ) : null}
      <span className="min-w-0">{label}</span>
    </span>
  );
}

function KpiTile({
  family,
  icon,
  label,
  value,
  unit,
  caption,
  detail,
  series,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Card>, 'children'> & {
  family: KpiFamily;
  /** A lucide icon, drawn at 16px in the tone. */
  icon?: React.ReactNode;
  label: React.ReactNode;
  /** The figure, or the words that say why there is none. */
  value: React.ReactNode;
  /** A word beside the figure, muted: "total", "median". */
  unit?: React.ReactNode;
  /** A line above the figure, muted: "Last 30 days". */
  caption?: React.ReactNode;
  /** The line under the tile, smaller: a split, a p75, why it is missing. */
  detail?: React.ReactNode;
  /** The figure's values over the range, oldest first, `null` where unmeasured; left out, no sparkline. */
  series?: readonly (number | null)[];
}) {
  return (
    <Card data-slot="kpi-tile" className={cn('min-w-0 gap-3 px-4 py-3.5 sm:px-4.5 sm:py-4', className)} {...props}>
      <KpiHead family={family} icon={icon} label={label} />
      <div className="mt-auto flex flex-col gap-1.5">
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
          <span className="flex min-w-0 flex-col gap-0.5">
            {caption ? <span className="text-xs text-fg-muted">{caption}</span> : null}
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
              <span className="figures min-w-0 text-[22px] leading-[1.15] font-medium tracking-[-0.015em] break-words text-fg sm:text-[24px]">
                {value}
              </span>
              {unit ? <span className="text-sm text-fg-muted">{unit}</span> : null}
            </span>
          </span>
          {series ? <Sparkline values={series} tone={FAMILY_TONE[family]} className="min-w-16 flex-1 basis-20" /> : null}
        </div>
        {detail ? <span className="text-xs break-words text-fg-muted">{detail}</span> : null}
      </div>
    </Card>
  );
}

function KpiTileSkeleton({
  family,
  icon,
  label,
  sparkline = false,
  detail,
  className,
}: {
  family: KpiFamily;
  icon?: React.ReactNode;
  label: React.ReactNode;
  /** Whether the tile it stands for draws a sparkline, so the placeholder holds its place. */
  sparkline?: boolean;
  /** A bar where the detail line will be, for a tile that always has one. */
  detail?: React.ReactNode;
  className?: string;
}) {
  return (
    <Card data-slot="kpi-tile" className={cn('min-w-0 gap-3 px-4 py-3.5 sm:px-4.5 sm:py-4', className)}>
      <KpiHead family={family} icon={icon} label={label} />
      <div className="mt-auto flex flex-col gap-1.5">
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
          <span className="flex h-[25px] items-center sm:h-7">
            <Skeleton shape="sm" className="h-5 w-20" />
          </span>
          {sparkline ? <Skeleton shape="sm" className="h-10 min-w-16 flex-1 basis-20 opacity-60" /> : null}
        </div>
        {detail ? <span className="text-xs text-fg-muted">{detail}</span> : null}
      </div>
    </Card>
  );
}

function KpiGrid({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="kpi-grid" className={cn('grid grid-cols-2 gap-3 lg:grid-cols-4', className)} {...props} />;
}

export { KpiGrid, KpiTile, KpiTileSkeleton };
export type { KpiFamily };
