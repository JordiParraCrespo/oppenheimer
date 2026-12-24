import { createFileRoute } from '@tanstack/react-router';
import { planFilterBeforeLoad } from '@/tasks/lib/plan-filter-memory';
import { planScopeSearchSchema } from '@/tasks/plan-filters/lib/plan-scope';
import { MilestonesScreen } from '@/tasks/screens/milestones/milestones';

/**
 * Plan's Milestones: the timeline, one track per project; `?project=` narrows
 * it, and a visit without it takes the one Milestones was last left with on
 * this device.
 */
export const Route = createFileRoute('/_authenticated/plan/milestones')({
  validateSearch: planScopeSearchSchema,
  beforeLoad: planFilterBeforeLoad('milestones'),
  component: MilestonesScreen,
});
