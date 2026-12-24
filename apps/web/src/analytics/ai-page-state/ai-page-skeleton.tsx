import { PanelGrid } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { AiChartPanelSkeleton } from '../components/ai-chart-panel-skeleton';
import { AnalyticsTilesSkeleton } from '../components/analytics-tiles-skeleton';
import type { KpiFigure } from '../lib/kpi-figures';

/**
 * An AI page before it answers, in the shape it lands in: its tiles with
 * their labels, its charts' panels two by two with their titles, then
 * whatever follows them across the page (`children`), so no heading moves
 * when the figures arrive.
 */
export function AiPageSkeleton({
  tiles,
  charts,
  children,
}: {
  tiles: Readonly<Record<string, KpiFigure>>;
  charts: readonly string[];
  /** The placeholders of the full-width panels under the charts, in order; left out for a page with none. */
  children?: ReactNode;
}) {
  return (
    <div aria-busy className="contents">
      <LoadingStatus />
      <AnalyticsTilesSkeleton figures={tiles} />
      <PanelGrid>
        {charts.map((title) => (
          <AiChartPanelSkeleton key={title} title={title} />
        ))}
      </PanelGrid>
      {children}
    </div>
  );
}
