import type { ProjectId } from '@oppenheimer/shared';

/** A week of one model's usage on one project, as the sessions module reports it. */
export interface PlanUsageWeek {
  weekStart: string;
  projectId: ProjectId;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  /** Exact dollars, as a decimal string. */
  costUsd: string;
}
