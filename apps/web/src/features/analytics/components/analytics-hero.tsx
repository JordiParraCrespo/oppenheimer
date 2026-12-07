import type { Analytics } from '@oppenheimer/frontend-consumer';
import { formatPoints, formatTokens, formatUsd, formatWorkTime } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsKpi } from './analytics-kpi';

/**
 * The range's headline, one tile a figure: your attended and open time, the
 * agents' and bots' tokens, what they would cost at API prices, the weekly
 * limit and the 5-hour window in points, messages and tool calls. A tile that
 * totals both sources says what each spent under it; the messages are the
 * sessions', with the bots' chat messages beside them, never summed. A cost
 * with no price and a window nobody reports say so, never 0; the models below
 * say which models have no price.
 */
export function AnalyticsHero({ data, locale }: { data: Analytics; locale: string }) {
  const { t } = useTranslation();
  const { totals } = data;
  const { sessions, bots } = data.bySource;
  const points = (value: number | null) =>
    value === null
      ? t('analytics.cards.planUnknown')
      : `${formatPoints(value, locale)} ${t('analytics.cards.planUnit')}`;
  const cost = (value: number | null) =>
    value === null ? t('analytics.cards.costNone') : formatUsd(value, locale);
  // Only a range that read the bots splits; a project's read has none to split.
  const split = (format: (figures: NonNullable<typeof bots>) => string) =>
    bots ? t('analytics.ai.split', { sessions: format(sessions), bots: format(bots) }) : undefined;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <AnalyticsKpi
        label={t('analytics.cards.attended')}
        value={formatWorkTime(totals.attendedSeconds, locale)}
      />
      <AnalyticsKpi
        label={t('analytics.cards.tokens')}
        value={formatTokens(totals.tokens, locale)}
        detail={split((figures) => formatTokens(figures.tokens, locale))}
      />
      <AnalyticsKpi
        label={t('analytics.cards.cost')}
        value={cost(totals.costUsd)}
        detail={split((figures) => cost(figures.costUsd))}
      />
      <AnalyticsKpi label={t('analytics.cards.sevenDay')} value={points(totals.sevenDayPercent)} />
      <AnalyticsKpi
        label={t('analytics.cards.open')}
        value={formatWorkTime(totals.openSeconds, locale)}
      />
      <AnalyticsKpi
        label={t('analytics.cards.messages')}
        value={formatPoints(sessions.messages, locale, 0)}
        detail={
          bots
            ? t('analytics.ai.botMessages', {
                count: bots.messages,
                formatted: formatPoints(bots.messages, locale, 0),
              })
            : undefined
        }
      />
      <AnalyticsKpi
        label={t('analytics.cards.tools')}
        value={formatPoints(totals.toolCalls, locale, 0)}
        detail={split((figures) => formatPoints(figures.toolCalls, locale, 0))}
      />
      <AnalyticsKpi label={t('analytics.cards.fiveHour')} value={points(totals.fiveHourPercent)} />
    </div>
  );
}
