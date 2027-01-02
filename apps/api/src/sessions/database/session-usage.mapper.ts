import { SafeMath } from '@oppenheimer/math';
import type { ProjectId } from '@oppenheimer/shared';
import type { SessionUsageWeek } from './session-usage.repository.port';

/** A sum as the aggregate returns it: a numeric string, a number, or null for nothing summed. */
function summed(value: unknown): number {
  const total = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isFinite(total) ? total : 0;
}

/** A sum of dollars with the digits Postgres sent, less its trailing zeros; `0` for nothing summed. */
function summedDecimal(value: unknown): string {
  const text = String(value ?? 0);
  return SafeMath.isDecimal(text) ? SafeMath.normalize(text) : '0';
}

/** A row of the weekly usage aggregate: its project's id, and the rest as the driver sent it. */
export interface SessionUsageRow extends Record<string, unknown> {
  projectId: ProjectId;
}

/** The weekly usage aggregate's rows, as `SessionUsageRepository` reads them. */
export class SessionUsageMapper {
  /**
   * One row of the weekly usage aggregate. Postgres sums `bigint` and `numeric`
   * into `numeric`, which `pg` returns as a string, so every figure is read
   * here once rather than at each caller: a count as a number, the cost as the
   * decimal it is.
   */
  static toWeek(record: SessionUsageRow): SessionUsageWeek {
    return {
      weekStart: String(record.weekStart),
      projectId: record.projectId,
      model: typeof record.model === 'string' ? record.model : null,
      inputTokens: summed(record.inputTokens),
      outputTokens: summed(record.outputTokens),
      cacheReadTokens: summed(record.cacheReadTokens),
      cacheWriteTokens: summed(record.cacheWriteTokens),
      costUsd: summedDecimal(record.costUsd),
      unreported: {
        inputTokens: summed(record.unreportedInputTokens),
        outputTokens: summed(record.unreportedOutputTokens),
        cacheReadTokens: summed(record.unreportedCacheReadTokens),
        cacheWriteTokens: summed(record.unreportedCacheWriteTokens),
      },
      turns: summed(record.turns),
    };
  }
}
