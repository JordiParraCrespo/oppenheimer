import type { BotAnalytics } from '@oppenheimer/frontend-consumer';
import { formatPoints, formatTokens, formatUsd } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { formatMs, formatShare } from '../lib/bots-view';
import { AnalyticsKpi } from './analytics-kpi';

/**
 * The Bots tab's headline, a tile a figure: the turns and the share that
 * ended well, what they cost, what they asked you and how long you took,
 * goals met, automation runs and artifacts kept. A share, a price or a time
 * nothing measured says so, never 0. Artifacts are drawn only where the
 * workspace has them on.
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

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <AnalyticsKpi
        label={t('analytics.bots.cards.turns')}
        value={count(totals.turns)}
        detail={t('analytics.bots.cards.turnsDetail', {
          cancelled: count(totals.cancelled),
          failed: count(totals.failed),
        })}
      />
      <AnalyticsKpi
        label={t('analytics.bots.cards.endedWell')}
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
      <AnalyticsKpi
        label={t('analytics.bots.cards.cost')}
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
      <AnalyticsKpi
        label={t('analytics.bots.cards.approvals')}
        value={count(totals.approvalsAsked)}
        detail={t('analytics.bots.cards.approvalsDetail', {
          approved: count(totals.approvalsApproved),
          questions: count(totals.questionsAsked),
        })}
      />
      <AnalyticsKpi
        label={t('analytics.bots.cards.decide')}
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
      <AnalyticsKpi
        label={t('analytics.bots.cards.goals')}
        value={
          totals.goalsEnded === 0 ? t('analytics.bots.cards.goalsNone') : count(totals.goalsMet)
        }
        detail={
          totals.goalsEnded === 0
            ? undefined
            : t('analytics.bots.cards.goalsDetail', { count: totals.goalsEnded })
        }
      />
      <AnalyticsKpi
        label={t('analytics.bots.cards.runs')}
        value={count(totals.automationRuns)}
        detail={t('analytics.bots.cards.runsDetail', {
          skipped: count(totals.automationRunsSkipped),
          failed: count(totals.automationRunsFailed),
        })}
      />
      {artifactsOn ? (
        <AnalyticsKpi
          label={t('analytics.bots.cards.artifacts')}
          value={count(totals.artifactsKept)}
          detail={t('analytics.bots.cards.artifactsDetail')}
        />
      ) : null}
    </div>
  );
}
