import {
  AgentMark,
  cn,
  type DataTone,
  HourDial,
  Panel,
  PanelGrid,
  RingChart,
} from '@oppenheimer/design-system-web';
import type { Analytics } from '@oppenheimer/frontend-consumer';
import { formatClockHour, formatTokens, formatUsd } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { shareOf } from '../../lib/analytics-view';
import { busiestHour, modelMarkOf } from './lib/analytics-year';

/** The ring's colours: the three busiest models, then the rest as one muted arc. */
const RING_TONES: readonly DataTone[] = ['chart-1', 'chart-2', 'chart-3'];
const TONE_CLASS: Partial<Record<DataTone, string>> = {
  'chart-1': 'bg-chart-1',
  'chart-2': 'bg-chart-2',
  'chart-3': 'bg-chart-3',
  muted: 'bg-fg-subtle',
};

/**
 * Which models did the work: the three busiest ranked with their agent's
 * mark, every model's share of the tokens as a ring with its tokens and cost,
 * and the hour of the day the agents wrote the most messages in.
 */
export function AnalyticsModels({ data, locale }: { data: Analytics; locale: string }) {
  const { t } = useTranslation();
  const total = data.models.reduce((sum, row) => sum + row.tokens, 0);
  const top = data.models.slice(0, RING_TONES.length);
  const rest = data.models.slice(RING_TONES.length);
  const restTokens = rest.reduce((sum, row) => sum + row.tokens, 0);
  const segments = [
    ...top.map((row, i) => ({
      key: row.model,
      label: row.model,
      value: row.tokens,
      tone: RING_TONES[i] ?? 'muted',
    })),
    ...(rest.length
      ? [
          {
            key: 'rest',
            label: t('analytics.tokens.otherModels'),
            value: restTokens,
            tone: 'muted' as const,
          },
        ]
      : []),
  ];
  const peak = busiestHour(data.messagesByHour);

  return (
    <>
      {top.length ? (
        <ol className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-3 p-0">
          {top.map((row, i) => {
            const mark = modelMarkOf(row.model);
            return (
              <li
                key={row.model}
                className="flex min-w-0 items-start gap-3 rounded-lg border border-border-subtle bg-card px-4 py-3.5"
              >
                {mark ? <AgentMark agent={mark} className="mt-0.5 size-5" /> : null}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[15px] text-fg" title={row.model}>
                    {row.model}
                  </span>
                  <span className="figures text-xs text-fg-muted">
                    {t('analytics.models.rankDetail', {
                      share: shareOf(row.tokens, total),
                      tokens: formatTokens(row.tokens, locale),
                    })}
                  </span>
                  <span className="text-xs text-fg-subtle">
                    {[
                      t('analytics.models.messages', { count: row.messages }),
                      t('analytics.models.sessions', { count: row.sessions }),
                      row.costUsd === null
                        ? t('analytics.models.noPrice')
                        : formatUsd(row.costUsd, locale),
                    ].join(' · ')}
                  </span>
                </div>
                <span className="figures text-xs text-fg-subtle">{i + 1}</span>
              </li>
            );
          })}
        </ol>
      ) : null}
      <PanelGrid>
        <Panel title={t('analytics.models.share')}>
          {segments.length ? (
            <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
              <RingChart
                segments={segments}
                value={data.models.length}
                label={t('analytics.models.ringLabel', { count: data.models.length })}
              />
              <ul className="m-0 flex min-w-[180px] flex-1 list-none flex-col gap-2.5 p-0">
                {segments.map((segment) => (
                  <li key={segment.key} className="flex min-w-0 items-center gap-2 text-sm">
                    <span
                      aria-hidden
                      className={cn('size-2 shrink-0 rounded-pill', TONE_CLASS[segment.tone])}
                    />
                    <span className="truncate text-fg" title={segment.label}>
                      {segment.label}
                    </span>
                    <span className="figures ml-auto pl-2 text-xs text-fg-muted">
                      {shareOf(segment.value, total)}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="m-0 text-sm text-fg-muted">{t('analytics.models.none')}</p>
          )}
          {data.unpricedModels.length ? (
            <p className="m-0 text-xs text-fg-muted">
              {t('analytics.models.unpriced', { models: data.unpricedModels.join(', ') })}
            </p>
          ) : null}
        </Panel>
        <Panel title={t('analytics.hours.title')}>
          {peak === null ? (
            <p className="m-0 text-sm text-fg-muted">{t('analytics.hours.none')}</p>
          ) : (
            <HourDial
              values={data.messagesByHour}
              hourLabels={{
                start: formatClockHour(0, locale),
                noon: formatClockHour(12, locale),
                end: formatClockHour(23, locale),
              }}
              value={formatClockHour(peak, locale)}
              label={t('analytics.hours.busiest')}
              readout={(hour, count) => ({
                value: formatClockHour(hour, locale),
                label: t('analytics.models.messages', { count }),
              })}
              aria-label={t('analytics.hours.label', { hour: formatClockHour(peak, locale) })}
            />
          )}
        </Panel>
      </PanelGrid>
    </>
  );
}
