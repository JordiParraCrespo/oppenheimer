import { KpiGrid } from '@oppenheimer/design-system-web';
import type { Analytics } from '@oppenheimer/frontend-consumer';
import { formatPoints, formatTokens, formatUsd, formatWorkTime } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsTile } from '../../components/analytics-tile';
import { OVERVIEW_FIGURES as FIGURES } from '../../lib/kpi-figures';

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
  const total = t('analytics.kpi.total');
  const cost = (value: number | null) =>
    value === null ? t('analytics.cards.costNone') : formatUsd(value, locale);
  // Only a range that read the bots splits; a project's read has none to split.
  const split = (format: (figures: NonNullable<typeof bots>) => string) =>
    bots ? t('analytics.ai.split', { sessions: format(sessions), bots: format(bots) }) : undefined;
  const plan = (figure: typeof FIGURES.sevenDay | typeof FIGURES.fiveHour, value: number | null) =>
    value === null ? (
      <AnalyticsTile figure={figure} value={t('analytics.cards.planUnknown')} />
    ) : (
      <AnalyticsTile
        figure={figure}
        value={formatPoints(value, locale)}
        unit={t('analytics.cards.planUnit')}
      />
    );

  return (
    <KpiGrid>
      <AnalyticsTile
        figure={FIGURES.attended}
        value={formatWorkTime(totals.attendedSeconds, locale)}
        unit={total}
        series={data.attendedByDay}
      />
      <AnalyticsTile
        figure={FIGURES.tokens}
        value={formatTokens(totals.tokens, locale)}
        unit={total}
        series={data.tokensByDay}
        detail={split((figures) => formatTokens(figures.tokens, locale))}
      />
      <AnalyticsTile
        figure={FIGURES.cost}
        value={cost(totals.costUsd)}
        unit={totals.costUsd === null ? undefined : total}
        series={totals.costUsd === null ? undefined : data.costByDay}
        detail={split((figures) => cost(figures.costUsd))}
      />
      {plan(FIGURES.sevenDay, totals.sevenDayPercent)}
      <AnalyticsTile
        figure={FIGURES.open}
        value={formatWorkTime(totals.openSeconds, locale)}
        unit={total}
        series={data.openByDay}
      />
      <AnalyticsTile
        figure={FIGURES.messages}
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
      <AnalyticsTile
        figure={FIGURES.tools}
        value={formatPoints(totals.toolCalls, locale, 0)}
        detail={split((figures) => formatPoints(figures.toolCalls, locale, 0))}
      />
      {plan(FIGURES.fiveHour, totals.fiveHourPercent)}
    </KpiGrid>
  );
}
