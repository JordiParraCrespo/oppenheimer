/** The ways Claude Code says a background task ended, in its own words. */
const REPORTED_TASK_STATUSES = ['completed', 'failed', 'killed', 'stopped'] as const;

/**
 * How a background task the agent started ended, as Claude Code reports it;
 * `stopped` for one with no end on record (Claude Code was closed while it
 * ran), and `unknown` for a status this does not know, never taken for a success.
 */
export type ChatTaskStatus = (typeof REPORTED_TASK_STATUSES)[number] | 'unknown';

export function taskStatusOf(reported: string): ChatTaskStatus {
  return REPORTED_TASK_STATUSES.find((status) => status === reported) ?? 'unknown';
}
