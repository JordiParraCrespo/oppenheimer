import { FigureTable, FigureTableRowSkeleton } from '@oppenheimer/design-system-web';
import type { AnalyticsBreakdownGroup } from '@oppenheimer/frontend-consumer';
import { SessionsBreakdownHead } from './sessions-breakdown-head';

const ROWS = [0, 1, 2, 3, 4, 5];

/**
 * A page of the Sessions tab's table before it answers: the heads written, a
 * row placeholder per usual row, with the figures that give way on a narrow
 * page giving way here too.
 */
export function SessionsBreakdownSkeleton({ group }: { group: AnalyticsBreakdownGroup }) {
  const sessionFigures = [undefined, undefined, 'xl', '2xl', '2xl', '4xl', '4xl'] as const;
  const figures = group === 'sessions' ? sessionFigures : (['lg', ...sessionFigures] as const);
  return (
    <FigureTable>
      <SessionsBreakdownHead group={group} />
      {ROWS.map((index) => (
        <FigureTableRowSkeleton key={index} index={index} figures={figures} />
      ))}
    </FigureTable>
  );
}
