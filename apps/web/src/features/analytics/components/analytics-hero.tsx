import { ChartHero, Panel } from '@oppenheimer/design-system-web';
import type { Analytics } from '@oppenheimer/frontend-consumer';
import {
  formatPoints,
  formatTokens,
  formatUsd,
  formatWorkTime,
  StatChange,
} from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { costDetailOf, shareOf } from '../lib/analytics-view';

function Fact({ label, value, detail }: { label: string; value: ReactNode; detail: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="figures m-0 text-lg leading-tight text-fg">{value}</dd>
      <dd className="m-0 text-xs text-fg-muted">{detail}</dd>
    </div>
  );
}

/**
 * The range's headline: your attended time, the agents' tokens, what they
 * would cost at API prices and how far they moved the weekly limit, as four
 * large figures; under them your open time, the 5-hour window, tool calls and
 * messages. Each says how it compares with the range before; a cost with no
 * price and a window nobody reports say so, never 0.
 */
export function AnalyticsHero({ data, locale }: { data: Analytics; locale: string }) {
  const { t } = useTranslation();
  const { totals, previous } = data;
  const compare = {
    vsPrevious: t('analytics.cards.vsPrevious'),
    noPrevious: t('analytics.cards.noPrevious'),
  };
  const costDetail = costDetailOf(totals, previous);
  const messages = data.models.reduce((sum, row) => sum + row.messages, 0);
  // The session list stops at 500; the projects count every session.
  const sessions = data.projects.reduce((sum, row) => sum + row.sessions, 0);
  const unknown = (
    <span className="text-2xl text-fg-muted">{t('analytics.cards.planUnknown')}</span>
  );
  const detail = (node: ReactNode) => <span className="text-xs text-fg-muted">{node}</span>;

  return (
    <Panel>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,190px),1fr))] gap-x-8 gap-y-7">
        <ChartHero
          label={t('analytics.cards.attended')}
          value={formatWorkTime(totals.attendedSeconds, locale)}
          delta={detail(
            t('analytics.cards.attendedDetail', {
              share: shareOf(totals.attendedSeconds, totals.openSeconds),
            }),
          )}
        />
        <ChartHero
          label={t('analytics.cards.tokens')}
          value={formatTokens(totals.tokens, locale)}
          delta={detail(
            <StatChange
              {...compare}
              now={totals.tokens}
              before={previous?.tokens}
              higherIsBetter={null}
            />,
          )}
        />
        <ChartHero
          label={t('analytics.cards.cost')}
          value={
            totals.costUsd === null
              ? t('analytics.cards.costNone')
              : formatUsd(totals.costUsd, locale)
          }
          delta={detail(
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
            ),
          )}
        />
        <ChartHero
          label={t('analytics.cards.sevenDay')}
          value={
            totals.sevenDayPercent === null ? (
              unknown
            ) : (
              <>
                {formatPoints(totals.sevenDayPercent, locale)}
                <span className="ml-1.5 text-base font-normal text-fg-muted">
                  {t('analytics.cards.planUnit')}
                </span>
              </>
            )
          }
          delta={detail(
            totals.sevenDayPercent === null ? (
              t('analytics.cards.planUnknownDetail')
            ) : (
              <StatChange
                {...compare}
                now={totals.sevenDayPercent}
                before={previous?.sevenDayPercent}
                higherIsBetter={false}
              />
            ),
          )}
        />
      </div>
      <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-x-8 gap-y-5 border-t border-border-subtle pt-5">
        <Fact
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
        <Fact
          label={t('analytics.cards.fiveHour')}
          value={
            totals.fiveHourPercent === null
              ? t('analytics.cards.planUnknown')
              : `${formatPoints(totals.fiveHourPercent, locale)} ${t('analytics.cards.planUnit')}`
          }
          detail={
            totals.fiveHourPercent === null ? (
              t('analytics.cards.planUnknownDetail')
            ) : (
              <StatChange
                {...compare}
                now={totals.fiveHourPercent}
                before={previous?.fiveHourPercent}
                higherIsBetter={false}
              />
            )
          }
        />
        <Fact
          label={t('analytics.cards.tools')}
          value={formatPoints(totals.toolCalls, locale, 0)}
          detail={
            <StatChange
              {...compare}
              now={totals.toolCalls}
              before={previous?.toolCalls}
              higherIsBetter={null}
            />
          }
        />
        <Fact
          label={t('analytics.cards.messages')}
          value={formatPoints(messages, locale, 0)}
          detail={t('analytics.models.sessions', { count: sessions })}
        />
      </dl>
    </Panel>
  );
}
