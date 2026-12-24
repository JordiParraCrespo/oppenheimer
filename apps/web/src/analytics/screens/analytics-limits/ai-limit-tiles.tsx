import { KpiGrid } from '@oppenheimer/design-system-web';
import type { LimitPace, LimitSeries } from '@oppenheimer/frontend-consumer';
import { formatPoints } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsTile } from '../../components/analytics-tile';
import { LIMIT_FIGURES as FIGURES } from '../../lib/kpi-figures';
import { paceDetail, runsOutDetail, runsOutValue } from './lib/pace-words';

/**
 * The Limits page's headline: the week used, its pace, the day it runs out at
 * that pace, all three of the account that runs out first, and how many
 * windows of every account reached 100%.
 */
export function AiLimitTiles({
  pace,
  account,
  weekly,
  fiveHour,
  at,
  locale,
}: {
  /** The account whose week runs out first; undefined when none reports one. */
  pace: LimitPace | undefined;
  /** That account's name, where there are several to tell apart. */
  account: string | null;
  weekly: readonly LimitSeries[];
  fiveHour: readonly LimitSeries[];
  at: (ms: number) => string;
  locale: string;
}) {
  const { t } = useTranslation();
  const words = { t, locale, at };
  const count = (rows: readonly LimitSeries[], pick: 'windows' | 'windowsFull') =>
    rows.reduce((sum, row) => sum + row[pick], 0);
  // The week's curve of the account the tiles speak for, a gap where it reported nothing.
  const paceCurve =
    pace?.usedPercent == null
      ? undefined
      : weekly.find((row) => row.hostId === pace.hostId && row.agent === pace.agent)?.values;

  return (
    <KpiGrid>
      <AnalyticsTile
        figure={FIGURES.weekUsed}
        series={paceCurve}
        value={
          pace?.usedPercent == null
            ? t('analytics.cards.planUnknown')
            : t('analytics.ai.percent', { value: formatPoints(pace.usedPercent, locale, 0) })
        }
        detail={
          pace?.observedAt == null
            ? undefined
            : [account, t('analytics.ai.limits.asOf', { date: at(pace.observedAt) })]
                .filter(Boolean)
                .join(' · ')
        }
      />
      <AnalyticsTile
        figure={FIGURES.pace}
        value={
          pace?.perDay == null
            ? t('analytics.ai.efficiency.notMeasured')
            : t('analytics.ai.limits.perDay', { points: formatPoints(pace.perDay, locale) })
        }
        detail={paceDetail(pace, words)}
      />
      <AnalyticsTile
        figure={FIGURES.runsOut}
        value={runsOutValue(pace, words)}
        detail={runsOutDetail(pace, words)}
      />
      <AnalyticsTile
        figure={FIGURES.windowsFull}
        value={
          weekly.length
            ? t('analytics.ai.limits.fullOf', {
                full: count(weekly, 'windowsFull'),
                windows: count(weekly, 'windows'),
              })
            : t('analytics.cards.planUnknown')
        }
        detail={
          fiveHour.length
            ? t('analytics.ai.limits.fiveHourFull', {
                full: count(fiveHour, 'windowsFull'),
                windows: count(fiveHour, 'windows'),
              })
            : undefined
        }
      />
    </KpiGrid>
  );
}
