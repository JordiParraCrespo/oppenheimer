/** A week of one model's usage on one project, as the sessions module reports it. */
export interface PlanUsageWeek {
  weekStart: string;
  projectId: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  /** Exact dollars, as a decimal string. */
  costUsd: string;
}
