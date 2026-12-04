import { BarList, Panel } from '@oppenheimer/design-system-web';
import type { Analytics } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { shareOf, toolNameOf } from '../lib/analytics-view';

/** How many rows each list shows: the rest are the long tail of a range. */
const ROWS = 8;

/**
 * Which tools the agents called, with how many failed and the calls in the
 * range before.
 */
export function AnalyticsTools({ data }: { data: Analytics }) {
  const { t } = useTranslation();
  const peakCalls = Math.max(0, ...data.tools.map((row) => row.calls));

  return (
    <Panel title={t('analytics.tools.title')} meta={t('analytics.tools.meta')}>
      {data.tools.length ? (
        <BarList
          rows={data.tools.slice(0, ROWS).map((row) => ({
            key: row.tool,
            label: (
              <span title={row.tool}>
                {row.server
                  ? t('analytics.tools.server', {
                      tool: toolNameOf(row.tool),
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
  );
}
