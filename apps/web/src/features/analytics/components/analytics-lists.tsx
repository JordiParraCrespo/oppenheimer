import { BarList, Panel, PanelGrid } from '@oppenheimer/design-system-web';
import type { Analytics } from '@oppenheimer/frontend-consumer';
import { formatTokens, formatUsd } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { shareOf } from '../lib/analytics-view';

/** How many rows each list shows: the rest are the long tail of a range. */
const ROWS = 8;

/**
 * Which models did the work, by tokens, with their messages, sessions and
 * cost; and which tools the agents called, with how many failed and the
 * calls in the range before.
 */
export function AnalyticsLists({ data, locale }: { data: Analytics; locale: string }) {
  const { t } = useTranslation();
  const tokensTotal = data.models.reduce((sum, row) => sum + row.tokens, 0);
  const peakCalls = Math.max(0, ...data.tools.map((row) => row.calls));

  return (
    <PanelGrid>
      <Panel title={t('analytics.models.title')}>
        {data.models.length ? (
          <BarList
            rows={data.models.slice(0, ROWS).map((row) => ({
              key: row.model,
              label: row.model,
              value: formatTokens(row.tokens, locale),
              share: shareOf(row.tokens, tokensTotal),
              previous: `${shareOf(row.tokens, tokensTotal)}%`,
              detail: [
                t('analytics.models.messages', { count: row.messages }),
                t('analytics.models.sessions', { count: row.sessions }),
                row.costUsd === null
                  ? t('analytics.models.noPrice')
                  : formatUsd(row.costUsd, locale),
              ].join(' · '),
            }))}
          />
        ) : (
          <p className="m-0 text-sm text-fg-muted">{t('analytics.models.none')}</p>
        )}
        {data.unpricedModels.length ? (
          <p className="m-0 text-xs text-fg-muted">
            {t('analytics.models.unpriced', { models: data.unpricedModels.join(', ') })}
          </p>
        ) : null}
      </Panel>
      <Panel title={t('analytics.tools.title')} meta={t('analytics.tools.meta')}>
        {data.tools.length ? (
          <BarList
            rows={data.tools.slice(0, ROWS).map((row) => ({
              key: row.tool,
              label: (
                <span title={row.tool}>
                  {row.server
                    ? t('analytics.tools.server', {
                        tool: row.tool.split('__').slice(2).join('__'),
                        server: row.server,
                      })
                    : row.tool}
                </span>
              ),
              value: row.calls,
              share: shareOf(row.calls, peakCalls),
              previous: row.previousCalls ?? undefined,
              // A tool with no failures says nothing; one the agent never reported on says so.
              detail:
                row.errors === null
                  ? t('analytics.tools.errorsUnknown')
                  : row.errors > 0
                    ? t('analytics.tools.errors', { rate: shareOf(row.errors, row.calls) })
                    : undefined,
            }))}
          />
        ) : (
          <p className="m-0 text-sm text-fg-muted">{t('analytics.tools.none')}</p>
        )}
      </Panel>
    </PanelGrid>
  );
}
