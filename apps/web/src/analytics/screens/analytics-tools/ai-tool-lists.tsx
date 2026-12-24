import { BarList, Panel, PanelGrid } from '@oppenheimer/design-system-web';
import type { ToolAnalytics, ToolAnalyticsTool } from '@oppenheimer/frontend-consumer';
import { formatPoints } from '@oppenheimer/frontend-web';
import { TOOL_FAILURE_RATE_MIN_CALLS } from '@oppenheimer/shared/schemas/analytics';
import { useTranslation } from 'react-i18next';
import { percentOf } from '../../lib/ai-figures';
import { shareOf, toolLabelOf } from '../../lib/analytics-view';

/**
 * The Tools page's ranked lists, as the API ranked them over every tool: the
 * tools that grew or appeared against the range before, and the failure rate
 * by tool (only tools with enough calls and a report of their failures).
 */
export function AiToolLists({ data, locale }: { data: ToolAnalytics; locale: string }) {
  const { t } = useTranslation();
  const number = (value: number) => formatPoints(value, locale, 0);
  const { grown, failing } = data;
  const peakGrowth = Math.max(0, ...grown.map((row) => row.calls - row.previousCalls));
  const label = (row: ToolAnalyticsTool) => <span title={row.tool}>{toolLabelOf(row, t)}</span>;

  return (
    <PanelGrid>
      <Panel title={t('analytics.ai.tools.grewTitle')} meta={t('analytics.ai.tools.grewMeta')}>
        {grown.length ? (
          <BarList
            rows={grown.map((row) => ({
              key: `${row.source}:${row.tool}`,
              label: label(row),
              value: `+${number(row.calls - row.previousCalls)}`,
              share: shareOf(row.calls - row.previousCalls, peakGrowth),
              detail:
                row.previousCalls === 0
                  ? t('analytics.ai.tools.appeared')
                  : t('analytics.ai.tools.grewFrom', {
                      from: number(row.previousCalls),
                      to: number(row.calls),
                    }),
            }))}
          />
        ) : (
          <p className="m-0 text-sm text-fg-muted">{t('analytics.ai.tools.grewNone')}</p>
        )}
      </Panel>
      <Panel
        title={t('analytics.ai.tools.failuresTitle')}
        meta={t('analytics.ai.tools.failuresMeta', { count: TOOL_FAILURE_RATE_MIN_CALLS })}
      >
        {failing.length ? (
          <BarList
            rows={failing.map((row) => ({
              key: `${row.source}:${row.tool}`,
              label: label(row),
              value: t('analytics.ai.percent', { value: percentOf(row.rate) }),
              share: percentOf(row.rate),
              detail: t('analytics.ai.tools.failedOf', {
                errors: number(row.errors ?? 0),
                calls: number(row.measuredCalls),
              }),
            }))}
          />
        ) : (
          <p className="m-0 text-sm text-fg-muted">{t('analytics.ai.tools.failuresNone')}</p>
        )}
      </Panel>
    </PanelGrid>
  );
}
