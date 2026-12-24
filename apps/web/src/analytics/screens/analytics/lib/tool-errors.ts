import type { TFunction } from 'i18next';
import { shareOf } from '../../../lib/analytics-view';

/** How often a tool failed: nothing for one that never did, and said so for one the agent never reported on. */
export function toolErrors(
  row: { errors: number | null; calls: number },
  t: TFunction,
): string | undefined {
  if (row.errors === null) return t('analytics.tools.errorsUnknown');
  if (row.errors === 0) return undefined;
  return t('analytics.tools.errors', { rate: shareOf(row.errors, row.calls) });
}
