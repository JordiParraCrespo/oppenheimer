import { FigureTable, FigureTableRowSkeleton } from '@oppenheimer/design-system-web';
import type { AnalyticsBreakdownGroup } from '@oppenheimer/frontend-consumer';
import { AnalyticsBreakdownHead } from './analytics-breakdown-head';

const ROWS = [0, 1, 2, 3, 4, 5];

/**
 * A page of the breakdown before it answers: the heads written, a row
 * placeholder per usual row, with the figures that give way on a narrow page
 * giving way here too.
 */
export function AnalyticsBreakdownSkeleton({ group }: { group: AnalyticsBreakdownGroup }) {
  const figures =
    group === 'sessions'
      ? ([undefined, undefined, 'xl', '2xl', '2xl'] as const)
      : (['lg', undefined, undefined, 'xl', '2xl', '2xl'] as const);
  return (
    <FigureTable>
      <AnalyticsBreakdownHead group={group} />
      {ROWS.map((index) => (
        <FigureTableRowSkeleton key={index} index={index} figures={figures} />
      ))}
    </FigureTable>
  );
}
