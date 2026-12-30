import type { TFunction } from 'i18next';

/** How many resets the line under a curve names before it only counts them. */
const NAMED_RESETS = 3;

/** An account's resets over the range: none, a few by their instant, or how many. */
export function resetsLine(
  resets: readonly number[],
  { t, at }: { t: TFunction; at: (ms: number) => string },
): string {
  const count = resets.length;
  if (count === 0) return t('analytics.ai.limits.resetsNone');
  if (count > NAMED_RESETS) return t('analytics.ai.limits.resets', { count });
  return t('analytics.ai.limits.resetsAt', { count, dates: resets.map(at).join(', ') });
}
