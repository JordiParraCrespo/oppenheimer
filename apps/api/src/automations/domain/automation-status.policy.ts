import type { AutomationStatus } from '@oppenheimer/shared/automations';
import type { AutomationEntity } from './automation.entity';
import type { AutomationRunDigest } from './automation-read.types';

/** An automation's one word: a run in progress shows even while it is paused. */
export function automationStatusOf(
  automation: Pick<AutomationEntity, 'isPaused'>,
  digest: Pick<AutomationRunDigest, 'running'> | undefined,
): AutomationStatus {
  if (digest?.running) return 'running';
  return automation.isPaused ? 'paused' : 'active';
}
