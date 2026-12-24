import { FigureTable, FigureTableRowSkeleton } from '@oppenheimer/design-system-web';
import { ToolsBreakdownHead } from './tools-breakdown-head';

const FIGURES = [undefined, 'md', 'lg'] as const;
const ROWS = [0, 1, 2, 3];

/** A page of the every-tool table before it answers: its head written, a row placeholder per usual row. */
export function ToolsBreakdownSkeleton() {
  return (
    <FigureTable>
      <ToolsBreakdownHead />
      {ROWS.map((index) => (
        <FigureTableRowSkeleton key={index} index={index} figures={FIGURES} />
      ))}
    </FigureTable>
  );
}
