import type { PlanUsageWeek } from './plan-usage.types';

/** Which agents a period's tokens were measured for: the headless ones, the only ones that report them, or none. */
export const PLAN_TOKENS_MEASURED = ['headless', 'none'] as const;
export type PlanTokensMeasured = (typeof PLAN_TOKENS_MEASURED)[number];

/** A period with no week of usage measured nothing, and one whose usage is not read (null) neither. */
export function tokensMeasuredBy(usage: readonly PlanUsageWeek[] | null): PlanTokensMeasured {
  return usage && usage.length > 0 ? 'headless' : 'none';
}
