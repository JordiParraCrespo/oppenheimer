import { KpiGrid } from '@oppenheimer/design-system-web';
import type { BotAnalytics } from '@oppenheimer/frontend-consumer';
import { formatPoints, formatTokens, formatUsd } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsTile } from '../../components/analytics-tile';
import { BOT_FIGURES as FIGURES, sumByDay } from '../../lib/kpi-figures';
import { formatMs, formatShare } from './lib/bots-view';

/**
 * The Bots tab's headline, a tile a figure: the turns and the share that
 * ended well, what they cost, what they asked you and how long you took,
 * goals met, automation runs and artifacts kept. A share, a price or a time
 * nothing measured says so, never 0. Artifacts are drawn only where the
 * workspace has them on. The read has turns and runs by day and nothing
 * else, so only those two draw a sparkline.
 */
export function BotsTiles({
  data,
  locale,
  artifactsOn,
}: {
  data: BotAnalytics;
  locale: string;
  artifactsOn: boolean;
}) {
  const { t } = useTranslation();
  const { totals } = data;
  const count = (value: number) => formatPoints(value, locale, 0);
  const ended = totals.completed + totals.cancelled + totals.failed;
  const total = t('analytics.kpi.total');
  const days = data.days.length;

  return (
    <KpiGrid>
      <AnalyticsTile
        figure={FIGURES.turns}
        value={count(totals.turns)}
        unit={total}
        series={sumByDay(
          days,
          data.wokeByDay.map((row) => row.turns),
        )}
        detail={t('analytics.bots.cards.turnsDetail', {
          cancelled: count(totals.cancelled),
          failed: count(totals.failed),
        })}
      />
      <AnalyticsTile
        figure={FIGURES.endedWell}
        value={
          totals.endedWell === null
            ? t('analytics.bots.cards.endedWellNone')
            : formatShare(totals.endedWell, locale)
        }
        detail={
          totals.endedWell === null
            ? undefined
            : t('analytics.bots.cards.endedWellDetail', { count: ended })
        }
      />
      <AnalyticsTile
        figure={FIGURES.cost}
        value={
          totals.costUsd === null
            ? t('analytics.bots.cards.noPrice')
            : formatUsd(totals.costUsd, locale)
        }
        detail={
          totals.unpricedTokens > 0
            ? t('analytics.bots.cards.costUnpricedDetail', {
                tokens: formatTokens(totals.tokens, locale),
                unpriced: formatTokens(totals.unpricedTokens, locale),
              })
            : t('analytics.bots.cards.costDetail', { tokens: formatTokens(totals.tokens, locale) })
        }
      />
      <AnalyticsTile
        figure={FIGURES.approvals}
        value={count(totals.approvalsAsked)}
        detail={t('analytics.bots.cards.approvalsDetail', {
          approved: count(totals.approvalsApproved),
          questions: count(totals.questionsAsked),
        })}
      />
      <AnalyticsTile
        figure={FIGURES.decide}
        value={
          totals.decideMedianMs === null
            ? t('analytics.bots.cards.decideNone')
            : formatMs(totals.decideMedianMs, locale)
        }
        detail={
          totals.decideP75Ms === null
            ? t('analytics.bots.cards.decideNoneDetail')
            : t('analytics.bots.cards.decideDetail', {
                value: formatMs(totals.decideP75Ms, locale),
                count: totals.decided,
              })
        }
      />
      <AnalyticsTile
        figure={FIGURES.goals}
        value={
          totals.goalsEnded === 0 ? t('analytics.bots.cards.goalsNone') : count(totals.goalsMet)
        }
        detail={
          totals.goalsEnded === 0
            ? undefined
            : t('analytics.bots.cards.goalsDetail', { count: totals.goalsEnded })
        }
      />
      <AnalyticsTile
        figure={FIGURES.runs}
        value={count(totals.automationRuns)}
        unit={total}
        series={sumByDay(days, Object.values(data.runsByDay))}
        detail={t('analytics.bots.cards.runsDetail', {
          skipped: count(totals.automationRunsSkipped),
          failed: count(totals.automationRunsFailed),
        })}
      />
      {artifactsOn ? (
        <AnalyticsTile
          figure={FIGURES.artifacts}
          value={count(totals.artifactsKept)}
          detail={t('analytics.bots.cards.artifactsDetail')}
        />
      ) : null}
    </KpiGrid>
  );
}
