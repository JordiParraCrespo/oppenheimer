import type { AutomationEntity } from './automation.entity';
import type { AutomationRunDigest } from './automation-read.types';

/** What an automation's one word can be. */
export const AUTOMATION_STATUSES = ['active', 'paused', 'running'] as const;
export type AutomationStatus = (typeof AUTOMATION_STATUSES)[number];

/** An automation's one word: a run in progress shows even while it is paused. */
export function automationStatusOf(
  automation: Pick<AutomationEntity, 'isPaused'>,
  digest: Pick<AutomationRunDigest, 'running'> | undefined,
): AutomationStatus {
  if (digest?.running) return 'running';
  return automation.isPaused ? 'paused' : 'active';
}
