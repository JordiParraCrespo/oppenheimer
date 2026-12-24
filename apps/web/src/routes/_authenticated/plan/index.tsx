import { createFileRoute } from '@tanstack/react-router';
import { boardSearchSchema } from '@/tasks/lib/board-search';
import { planFilterBeforeLoad } from '@/tasks/lib/plan-filter-memory';
import { BoardScreen } from '@/tasks/screens/board/board';

/**
 * Plan's board: `?project=` and `?milestone=` filter it, `?task=` opens a
 * task, `?start=` the Start session
 * dialog. A visit with no filter in the address takes the one the board was
 * last left with on this device.
 */
export const Route = createFileRoute('/_authenticated/plan/')({
  validateSearch: boardSearchSchema,
  beforeLoad: planFilterBeforeLoad('board'),
  component: BoardScreen,
});
