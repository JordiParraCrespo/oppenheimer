import { KpiGrid, KpiTile } from '@oppenheimer/design-system-web';
import type { WorkAnalytics } from '@oppenheimer/frontend-consumer';
import { formatShortDuration, formatUsd } from '@oppenheimer/frontend-web';
import { Duration } from '@oppenheimer/shared/time';
import { useTranslation } from 'react-i18next';
import { shareOf } from '../lib/work-analytics';
import { WORK_FIGURES as FIGURES, type WorkFigure } from '../lib/work-figures';

const HOUR_MS = Duration.hours(1).toMilliseconds();

/**
 * The range's headline, a tile a figure: completed and created, the median
 * cycle time with its p75, reopened, blocked now, on time, done by agents and
 * cost per completed task. A figure with nothing behind it says why, never 0.
 * Completed, created and done by agents draw their days (a week's bar in the
 * charts below is the same days summed); the rest have no day in the read.
 */
export function WorkTiles({ data, locale }: { data: WorkAnalytics; locale: string }) {
  const { t } = useTranslation();
  const { tiles } = data;
  const hours = (value: number) => formatShortDuration(value * HOUR_MS, t, 'wait');
  const cost = tiles.costPerCompleted;
  const total = t('analytics.kpi.total');
  const head = (figure: WorkFigure) => ({
    family: figure.family,
    icon: <figure.icon />,
    label: t(figure.label),
  });
  const completedByDay = data.completedByPersonByDay.map(
    (count, i) => count + (data.completedByAgentByDay[i] ?? 0),
  );

  return (
    <KpiGrid>
      <KpiTile
        {...head(FIGURES.completed)}
        value={tiles.completed}
        unit={total}
        series={completedByDay}
      />
      <KpiTile
        {...head(FIGURES.created)}
        value={tiles.created}
        unit={total}
        series={data.createdByDay}
      />
      <KpiTile
        {...head(FIGURES.cycleTime)}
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
      <KpiTile {...head(FIGURES.reopened)} value={tiles.reopened} />
      <KpiTile {...head(FIGURES.blockedNow)} value={tiles.blockedNow} />
      <KpiTile
        {...head(FIGURES.onTime)}
        value={tiles.onTime.withDueDate === 0 ? '—' : tiles.onTime.onTime}
        detail={
          tiles.onTime.withDueDate === 0
            ? t('analytics.work.tiles.onTimeNone')
            : t('analytics.work.tiles.onTimeOf', { count: tiles.onTime.withDueDate })
        }
      />
      <KpiTile
        {...head(FIGURES.doneByAgents)}
        value={tiles.doneByAgents}
        unit={total}
        series={data.completedByAgentByDay}
        detail={
          tiles.completed === 0
            ? undefined
            : t('analytics.work.tiles.doneByAgentsShare', {
                share: shareOf(tiles.doneByAgents, tiles.completed),
              })
        }
      />
      <KpiTile
        {...head(FIGURES.costPerCompleted)}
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
    </KpiGrid>
  );
}
