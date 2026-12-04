import { StatCard } from '@oppenheimer/design-system-web';
import type { Analytics } from '@oppenheimer/frontend-consumer';
import {
  formatPoints,
  formatTokens,
  formatUsd,
  formatWorkTime,
  StatChange,
} from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { costDetailOf, shareOf } from '../lib/analytics-view';

/**
 * The range's headline: your attended and open time, what the agents' tokens
 * would cost at API prices, how far they moved the plan's two windows, and
 * their tool calls, each against the range before. A cost with no price and a
 * window nobody reports say so, never 0.
 */
export function AnalyticsCards({ data, locale }: { data: Analytics; locale: string }) {
  const { t } = useTranslation();
  const { totals, previous } = data;
  const compare = {
    vsPrevious: t('analytics.cards.vsPrevious'),
    noPrevious: t('analytics.cards.noPrevious'),
  };
  const costDetail = costDetailOf(totals, previous);
  const plan = (value: number | null, before: number | null | undefined, label: string) =>
    value === null ? (
      <StatCard
        label={label}
        value={t('analytics.cards.planUnknown')}
        detail={t('analytics.cards.planUnknownDetail')}
      />
    ) : (
      <StatCard
        label={label}
        value={formatPoints(value, locale)}
        unit={t('analytics.cards.planUnit')}
        detail={<StatChange now={value} before={before} higherIsBetter={false} {...compare} />}
      />
    );

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-3">
      <StatCard
        label={t('analytics.cards.attended')}
        value={formatWorkTime(totals.attendedSeconds, locale)}
        detail={t('analytics.cards.attendedDetail', {
          share: shareOf(totals.attendedSeconds, totals.openSeconds),
        })}
      />
      <StatCard
        label={t('analytics.cards.open')}
        value={formatWorkTime(totals.openSeconds, locale)}
        detail={
          <StatChange
            {...compare}
            now={totals.openSeconds}
            before={previous?.openSeconds}
            higherIsBetter={null}
          />
        }
      />
      <StatCard
        label={t('analytics.cards.cost')}
        value={
          totals.costUsd === null
            ? t('analytics.cards.costNone')
            : formatUsd(totals.costUsd, locale)
        }
        detail={
          costDetail === 'unpriced' ? (
            t('analytics.cards.unpricedDetail', {
              tokens: formatTokens(totals.unpricedTokens, locale),
            })
          ) : costDetail === 'previousUnpriced' ? (
            t('analytics.cards.previousUnpriced')
          ) : (
            <StatChange
              {...compare}
              now={totals.costUsd}
              before={previous?.costUsd}
              higherIsBetter={false}
            />
          )
        }
      />
      {plan(totals.sevenDayPercent, previous?.sevenDayPercent, t('analytics.cards.sevenDay'))}
      {plan(totals.fiveHourPercent, previous?.fiveHourPercent, t('analytics.cards.fiveHour'))}
      <StatCard
        label={t('analytics.cards.tools')}
        value={totals.toolCalls}
        detail={
          <StatChange
            {...compare}
            now={totals.toolCalls}
            before={previous?.toolCalls}
            higherIsBetter={null}
          />
        }
      />
    </div>
  );
}
