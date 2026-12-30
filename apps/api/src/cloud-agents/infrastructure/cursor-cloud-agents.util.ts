import type { CloudAgentStatus } from '@oppenheimer/shared';
import { recordOf, textOf } from '@oppenheimer/shared/json';
import type { CloudAgentRunState } from '../application/cloud-agent-provider.port';

/** Cursor's run statuses, in ours. One Cursor adds later reads as `running` until it ends. */
const RUN_STATUSES: Readonly<Record<string, CloudAgentStatus>> = {
  CREATING: 'starting',
  RUNNING: 'running',
  WAITING_FOR_BACKGROUND_WORK: 'running',
  FINISHED: 'finished',
  ERROR: 'failed',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
};

/**
 * A run as Cursor answers it (`GET /v1/agents/{id}/runs/{runId}`, or the
 * `run` of a launch), in our words. `git.branches[]` is the agent's, not the
 * run's: its first branch and pull request are the ones shown.
 */
export function cursorRunState(input: unknown, runId: string): CloudAgentRunState {
  const run = recordOf(input);
  const branches = Array.isArray(recordOf(run.git).branches)
    ? (recordOf(run.git).branches as unknown[]).map(recordOf)
    : [];
  return {
    runId: textOf(run.id) ?? runId,
    status: RUN_STATUSES[textOf(run.status) ?? ''] ?? 'running',
    branch: branches.map((entry) => textOf(entry.branch)).find(Boolean) ?? null,
    pullRequestUrl: branches.map((entry) => textOf(entry.prUrl)).find(Boolean) ?? null,
    summary: textOf(run.result),
  };
}

/**
 * Cursor's error body: `{ "error": { "code", "message" } }`, or
 * `{ "code", "message" }` for an authentication refusal.
 */
export function errorOf(errorBody: string): { code: string | null; message: string | null } {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = recordOf(JSON.parse(errorBody));
  } catch {
    return { code: null, message: null };
  }
  const nested = recordOf(parsed.error);
  return {
    code: textOf(nested.code) ?? textOf(parsed.code),
    message: textOf(nested.message) ?? textOf(parsed.message) ?? textOf(parsed.error),
  };
}
