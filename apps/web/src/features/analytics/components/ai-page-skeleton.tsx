import { Panel, PanelGrid, Skeleton } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import type { KpiFigure } from '../lib/kpi-figures';
import { AnalyticsTilesSkeleton } from './analytics-tiles-skeleton';

/** A rising and falling line's points, as heights: a shape, not data. */
const POINTS = ['h-[40%]', 'h-[55%]', 'h-[35%]', 'h-[60%]', 'h-[45%]', 'h-[70%]', 'h-[50%]'];

/**
 * An AI page before it answers, in the shape it lands in: its tiles with
 * their labels, its charts' panels two by two with their titles, then its
 * table's own placeholder (`children`) when it has one, so no heading moves
 * when the figures arrive.
 */
export function AiPageSkeleton({
  tiles,
  charts,
  children,
}: {
  tiles: Readonly<Record<string, KpiFigure>>;
  charts: readonly string[];
  /** The table's placeholder, in its own panel; left out for a page with none. */
  children?: ReactNode;
}) {
  const chart = (
    <div aria-hidden className="flex h-50 items-end gap-3 pl-10.5">
      {POINTS.map((height, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a point's place is its identity.
        <Skeleton key={index} shape="sm" className={`min-w-0 flex-1 opacity-60 ${height}`} />
      ))}
    </div>
  );
  return (
    <div aria-busy className="contents">
      <LoadingStatus />
      <AnalyticsTilesSkeleton figures={tiles} />
      <PanelGrid>
        {charts.map((title) => (
          <Panel key={title} title={title}>
            {chart}
          </Panel>
        ))}
      </PanelGrid>
      {children}
    </div>
  );
}
