import { BarList, Panel } from '@oppenheimer/design-system-web';
import type { BotAnalytics, BotAnalyticsRow } from '@oppenheimer/frontend-consumer';
import { formatPoints, formatTokens, formatUsd } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { shareOf } from '../../lib/analytics-view';
import { formatMs, formatShare } from './lib/bots-view';

/**
 * The range by bot, most turns first: the bar is its share of the turns, the
 * line under it the share that ended well, tokens, cost, tool calls, cards
 * it asked you and its median turn time with p75. A row opens the bot.
 */
export function BotsBreakdown({ data, locale }: { data: BotAnalytics; locale: string }) {
  const { t } = useTranslation();
  const turns = data.rows.reduce((sum, row) => sum + row.turns, 0);
  const count = (value: number) => formatPoints(value, locale, 0);
  const time = (ms: number | null) =>
    ms === null ? t('analytics.bots.breakdown.noTime') : formatMs(ms, locale);
  const detail = (row: BotAnalyticsRow) =>
    t('analytics.bots.breakdown.detail', {
      endedWell:
        row.endedWell === null
          ? t('analytics.bots.breakdown.noEnded')
          : formatShare(row.endedWell, locale),
      tokens: formatTokens(row.tokens, locale),
      cost:
        row.costUsd === null
          ? t('analytics.bots.breakdown.noCost')
          : formatUsd(row.costUsd, locale),
      tools: count(row.toolCalls),
      asked: count(row.asked),
      median: time(row.turnMedianMs),
      p75: time(row.turnP75Ms),
    });

  return (
    <Panel title={t('analytics.bots.breakdown.title')}>
      {data.rows.length ? (
        <BarList
          rows={data.rows.map((row) => ({
            key: row.botId,
            label: row.name ? (
              <Link to="/bots/$botId" params={{ botId: row.botId }} className="hover:underline">
                {row.name}
              </Link>
            ) : (
              t('analytics.bots.breakdown.unnamedBot')
            ),
            value: t('analytics.bots.breakdown.turns', { count: row.turns }),
            share: shareOf(row.turns, turns),
            detail: detail(row),
          }))}
        />
      ) : (
        <p className="m-0 text-sm text-fg-muted">{t('analytics.bots.breakdown.none')}</p>
      )}
    </Panel>
  );
}
