import type { LimitPace } from '@oppenheimer/frontend-consumer';
import { formatPoints } from '@oppenheimer/frontend-web';
import type { TFunction } from 'i18next';

/** What the pace tiles are written with. */
interface PaceWords {
  t: TFunction;
  locale: string;
  /** An instant as a tile's figure ("Dec 8, 4 PM"). */
  at: (ms: number) => string;
}

/** Why there is no pace to read; no account reporting a week counts as no reading. */
function gapOf(pace: LimitPace | undefined, t: TFunction): string {
  return t(`analytics.ai.limits.gap.${pace?.gap ?? 'noReading'}`);
}

/** Under the pace: where it ends the week, or why it was not measured; nothing for a week already used up. */
export function paceDetail(
  pace: LimitPace | undefined,
  { t, locale, at }: PaceWords,
): string | undefined {
  if (pace?.status === 'ranOut' && pace.perDay == null) return undefined;
  if (pace?.perDay == null) return gapOf(pace, t);
  return t('analytics.ai.limits.paceDetail', {
    points: formatPoints(pace.perDay, locale),
    value: formatPoints(pace.projectedPercent ?? 0, locale, 0),
    date: at(pace.resetsAt ?? 0),
  });
}

/** When the week runs out at its pace, or that it did, does not, or was not measured. */
export function runsOutValue(pace: LimitPace | undefined, { t, at }: PaceWords): string {
  if (pace?.status === 'ranOut') return t('analytics.ai.limits.ranOut');
  if (pace?.status === 'doesNotRunOut') return t('analytics.ai.limits.notThisWeek');
  if (pace?.status === 'runsOut' && pace.runsOutAt !== null) return at(pace.runsOutAt);
  return t('analytics.ai.efficiency.notMeasured');
}

/** Under that: when a used-up week ran out, what the date means, or why there is none. */
export function runsOutDetail(
  pace: LimitPace | undefined,
  { t, at }: PaceWords,
): string | undefined {
  switch (pace?.status) {
    case 'ranOut':
      if (pace.runsOutAt === null) return undefined;
      return t('analytics.ai.limits.ranOutAt', { date: at(pace.runsOutAt) });
    case 'runsOut':
      return t('analytics.ai.limits.runsOutDetail');
    case 'doesNotRunOut':
      return t('analytics.ai.limits.doesNotRunOut');
    default:
      return gapOf(pace, t);
  }
}
