import { BarList, Panel } from '@oppenheimer/design-system-web';
import type { Analytics } from '@oppenheimer/frontend-consumer';
import { formatPoints, formatTokens, formatUsd } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { cacheHitRate, percentOf } from '../../lib/ai-figures';
import { shareOf } from '../../lib/analytics-view';
import { agentLabelOf } from '../../lib/sessions-view';

/**
 * A row per model, most tokens first: its share of the tokens, who ran it
 * (the session agents and how many bots), its sessions' and bots' tokens
 * apart, their messages apart (a bot's chat message is not a model
 * response), its cache hit rate and its cost.
 */
export function AiModelTable({ data, locale }: { data: Analytics; locale: string }) {
  const { t } = useTranslation();
  const total = data.models.reduce((sum, row) => sum + row.tokens, 0);
  const cost = (value: number | null) =>
    value === null ? t('analytics.models.noPrice') : formatUsd(value, locale);

  return (
    <Panel title={t('analytics.ai.models.tableTitle')} meta={t('analytics.ai.models.tableMeta')}>
      <BarList
        rows={data.models.map((row) => {
          const ranBy = [
            ...row.agents.map(agentLabelOf),
            ...(row.bots ? [t('analytics.ai.models.bots', { count: row.bots })] : []),
          ].join(', ');
          const hit = cacheHitRate(row);
          return {
            key: row.model,
            label: <span title={row.model}>{row.model}</span>,
            value: formatTokens(row.tokens, locale),
            share: shareOf(row.tokens, total),
            detail: [
              ranBy,
              row.bots && row.sessions
                ? t('analytics.ai.split', {
                    sessions: formatTokens(row.sources.sessions.tokens, locale),
                    bots: formatTokens(row.sources.bots.tokens, locale),
                  })
                : null,
              t('analytics.models.messages', {
                count: row.messages,
                formatted: formatPoints(row.messages, locale, 0),
              }),
              row.bots
                ? t('analytics.ai.botMessages', {
                    count: row.sources.bots.messages,
                    formatted: formatPoints(row.sources.bots.messages, locale, 0),
                  })
                : null,
              hit === null ? null : t('analytics.ai.models.cacheHitRow', { value: percentOf(hit) }),
              cost(row.costUsd),
            ]
              .filter(Boolean)
              .join(' · '),
          };
        })}
      />
    </Panel>
  );
}
