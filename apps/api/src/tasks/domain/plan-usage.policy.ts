import type { PlanTokensMeasured } from '@oppenheimer/shared';
import type { PlanUsageWeek } from './plan-usage.types';

/**
 * The weeks a period's tokens and cost are summed from; null when nothing was
 * measured: no week has usage, or usage is not read at all (null). Nothing
 * measured is answered as null, never as zero.
 */
export function measuredUsage(
  usage: readonly PlanUsageWeek[] | null,
): readonly PlanUsageWeek[] | null {
  return usage && usage.length > 0 ? usage : null;
}

export function tokensMeasuredBy(usage: readonly PlanUsageWeek[] | null): PlanTokensMeasured {
  return measuredUsage(usage) ? 'headless' : 'none';
}
