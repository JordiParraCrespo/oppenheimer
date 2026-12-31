import type { AutomationRunStatus, AutomationStatus } from '@oppenheimer/shared/automations';
import type { AutomationEntity } from './automation.entity';
import type { AutomationRunDigest } from './automation-read.types';

/** The statuses of a run that has not ended: its automation shows as running. */
export const UNFINISHED_RUN_STATUSES = [
  'queued',
  'running',
] as const satisfies readonly AutomationRunStatus[];

/** The status the history chart draws as a failure; every other listed run counts as a success. */
export const FAILED_RUN_STATUS = 'failed' satisfies AutomationRunStatus;

/** An automation's one word: a run in progress shows even while it is paused. */
export function automationStatusOf(
  automation: Pick<AutomationEntity, 'isPaused'>,
  digest: Pick<AutomationRunDigest, 'running'> | undefined,
): AutomationStatus {
  if (digest?.running) return 'running';
  return automation.isPaused ? 'paused' : 'active';
}
