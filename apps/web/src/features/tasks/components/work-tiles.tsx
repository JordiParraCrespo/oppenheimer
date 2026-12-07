import { StatCard } from '@oppenheimer/design-system-web';
import type { WorkAnalytics } from '@oppenheimer/frontend-consumer';
import { formatShortDuration, formatUsd } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { shareOf } from '../lib/work-analytics';

const HOUR_MS = 3_600_000;

/**
 * The range's headline, a tile a figure: completed and created, the median
 * cycle time with its p75, reopened, blocked now, on time, done by agents and
 * cost per completed task. A figure with nothing behind it says why, never 0.
 */
export function WorkTiles({ data, locale }: { data: WorkAnalytics; locale: string }) {
  const { t } = useTranslation();
  const { tiles } = data;
  const hours = (value: number) => formatShortDuration(value * HOUR_MS, t, 'wait');
  const cost = tiles.costPerCompleted;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label={t('analytics.work.tiles.completed')} value={tiles.completed} />
      <StatCard label={t('analytics.work.tiles.created')} value={tiles.created} />
      <StatCard
        label={t('analytics.work.tiles.cycleTime')}
        value={
          tiles.cycleTime.medianHours === null
            ? t('analytics.work.tiles.cycleNone')
            : hours(tiles.cycleTime.medianHours)
        }
        detail={
          tiles.cycleTime.p75Hours === null
            ? undefined
            : t('analytics.work.tiles.cycleP75', { value: hours(tiles.cycleTime.p75Hours) })
        }
      />
      <StatCard label={t('analytics.work.tiles.reopened')} value={tiles.reopened} />
      <StatCard label={t('analytics.work.tiles.blockedNow')} value={tiles.blockedNow} />
      <StatCard
        label={t('analytics.work.tiles.onTime')}
        value={tiles.onTime.withDueDate === 0 ? '—' : tiles.onTime.onTime}
        detail={
          tiles.onTime.withDueDate === 0
            ? t('analytics.work.tiles.onTimeNone')
            : t('analytics.work.tiles.onTimeOf', { count: tiles.onTime.withDueDate })
        }
      />
      <StatCard
        label={t('analytics.work.tiles.doneByAgents')}
        value={tiles.doneByAgents}
        detail={
          tiles.completed === 0
            ? undefined
            : t('analytics.work.tiles.doneByAgentsShare', {
                share: shareOf(tiles.doneByAgents, tiles.completed),
              })
        }
      />
      <StatCard
        label={t('analytics.work.tiles.costPerCompleted')}
        value={
          cost.costUsd === null
            ? t(`analytics.work.tiles.costReason.${cost.reason ?? 'not_measured'}`)
            : formatUsd(cost.costUsd, locale)
        }
        detail={
          cost.costUsd === null
            ? t(`analytics.work.tiles.costReasonDetail.${cost.reason ?? 'not_measured'}`)
            : t('analytics.work.tiles.costDetail')
        }
      />
    </div>
  );
}
