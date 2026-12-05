import type { Analytics } from '@oppenheimer/frontend-consumer';
import { formatPoints, formatTokens, formatUsd, formatWorkTime } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsKpi } from './analytics-kpi';

/**
 * The range's headline, one tile a figure: your attended and open time, the
 * agents' tokens and messages, what they would cost at API prices, the weekly
 * limit and the 5-hour window in points, and tool calls. A cost with no price
 * and a window nobody reports say so, never 0; the models below say which
 * models have no price.
 */
export function AnalyticsHero({ data, locale }: { data: Analytics; locale: string }) {
  const { t } = useTranslation();
  const { totals } = data;
  const messages = data.models.reduce((sum, row) => sum + row.messages, 0);
  const points = (value: number | null) =>
    value === null
      ? t('analytics.cards.planUnknown')
      : `${formatPoints(value, locale)} ${t('analytics.cards.planUnit')}`;

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-3">
      <AnalyticsKpi
        label={t('analytics.cards.attended')}
        value={formatWorkTime(totals.attendedSeconds, locale)}
      />
      <AnalyticsKpi
        label={t('analytics.cards.tokens')}
        value={formatTokens(totals.tokens, locale)}
      />
      <AnalyticsKpi
        label={t('analytics.cards.cost')}
        value={
          totals.costUsd === null
            ? t('analytics.cards.costNone')
            : formatUsd(totals.costUsd, locale)
        }
      />
      <AnalyticsKpi label={t('analytics.cards.sevenDay')} value={points(totals.sevenDayPercent)} />
      <AnalyticsKpi
        label={t('analytics.cards.open')}
        value={formatWorkTime(totals.openSeconds, locale)}
      />
      <AnalyticsKpi
        label={t('analytics.cards.messages')}
        value={formatPoints(messages, locale, 0)}
      />
      <AnalyticsKpi
        label={t('analytics.cards.tools')}
        value={formatPoints(totals.toolCalls, locale, 0)}
      />
      <AnalyticsKpi label={t('analytics.cards.fiveHour')} value={points(totals.fiveHourPercent)} />
    </div>
  );
}
