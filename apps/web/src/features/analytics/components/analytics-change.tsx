import { StatDelta } from '@oppenheimer/design-system-web';
import { changeOf } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * A card's line under its figure: the change against the range before, toned
 * when one way is better, or that there is nothing to compare with.
 */
export function AnalyticsChange({
  now,
  before,
  higherIsBetter,
}: {
  now: number | null;
  before: number | null | undefined;
  /** `null` when neither way is better. */
  higherIsBetter: boolean | null;
}) {
  const { t } = useTranslation();
  const change = changeOf(now, before, higherIsBetter);
  if (!change) return t('analytics.cards.noPrevious');
  return (
    <StatDelta value={change.value} tone={change.tone}>
      {t('analytics.cards.vsPrevious')}
    </StatDelta>
  );
}
