import type { PlanSummaryMilestone } from '@oppenheimer/shared/plan';
import type { MilestoneEntity } from './milestone.entity';

/** What `summarizePlan` reads of a milestone. */
export function milestoneSummaryOf(entity: MilestoneEntity): PlanSummaryMilestone {
  return {
    id: entity.id,
    projectId: entity.projectId,
    name: entity.name,
    targetDate: entity.targetDate,
  };
}
