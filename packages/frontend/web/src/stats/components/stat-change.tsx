import { StatDelta } from '@oppenheimer/design-system-web';
import { changeOf } from '../lib/stats-chart';

/**
 * A stat card's line under its figure: the change against the period before,
 * green or red when there is a better way for it to go, or that there is
 * nothing to compare with yet.
 */
export function StatChange({
  now,
  before,
  higherIsBetter,
  vsPrevious,
  noPrevious,
}: {
  now: number | null;
  before: number | null | undefined;
  /** `null` when neither way is better (tasks created, tokens). */
  higherIsBetter: boolean | null;
  /** What follows the change, as in "+8% against the range before". */
  vsPrevious: string;
  /** What shows when there is no period before to compare with. */
  noPrevious: string;
}) {
  const change = changeOf(now, before, higherIsBetter);
  if (!change) return noPrevious;
  return (
    <StatDelta value={change.value} tone={change.tone}>
      {vsPrevious}
    </StatDelta>
  );
}
