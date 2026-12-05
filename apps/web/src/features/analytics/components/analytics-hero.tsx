import { Sparkline, StatBar } from '@oppenheimer/design-system-web';
import type { Analytics } from '@oppenheimer/frontend-consumer';
import {
  formatCalendarDay,
  formatPoints,
  formatTokens,
  formatUsd,
  formatWorkTime,
  StatChange,
} from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { costDetailOf, peakDayOf, shareOf } from '../lib/analytics-view';
import { AnalyticsFigure } from './analytics-figure';
import { AnalyticsKpi } from './analytics-kpi';

/**
 * The range's headline: your attended time, the agents' tokens, what they
 * would cost at API prices and how far they moved the weekly limit, as four
 * tiles, each with its change against the range before and its run over the
 * range day by day; under them your open time, the 5-hour window, tool calls
 * and messages. A cost with no price and a window nobody reports say so,
 * never 0.
 */
export function AnalyticsHero({ data, locale }: { data: Analytics; locale: string }) {
  const { t } = useTranslation();
  const { totals, previous } = data;
  // The header says what the range is set against; a badge carries the change alone.
  const badge = { vsPrevious: '', noPrevious: '' };
  const compare = {
    vsPrevious: t('analytics.cards.vsPrevious'),
    noPrevious: t('analytics.cards.noPrevious'),
  };
  const costDetail = costDetailOf(totals, previous);
  const messages = data.models.reduce((sum, row) => sum + row.messages, 0);
  // The session list stops at 500; the projects count every session.
  const sessions = data.projects.reduce((sum, row) => sum + row.sessions, 0);
  const peakOn = (values: readonly number[]) => {
    const day = peakDayOf(data.days, values);
    return day ? t('analytics.cards.peakDay', { day: formatCalendarDay(day, locale) }) : null;
  };

  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-3">
        <AnalyticsKpi
          tone="chart-1"
          label={t('analytics.cards.attended')}
          value={formatWorkTime(totals.attendedSeconds, locale)}
          change={
            <StatChange
              {...badge}
              now={totals.attendedSeconds}
              before={previous?.attendedSeconds}
              higherIsBetter={null}
            />
          }
          changeLabel={compare.vsPrevious}
          detail={t('analytics.cards.attendedDetail', {
            share: shareOf(totals.attendedSeconds, totals.openSeconds),
          })}
          chart={<Sparkline values={data.attendedByDay} tone="chart-1" />}
        />
        <AnalyticsKpi
          tone="chart-2"
          label={t('analytics.cards.tokens')}
          value={formatTokens(totals.tokens, locale)}
          change={
            <StatChange
              {...badge}
              now={totals.tokens}
              before={previous?.tokens}
              higherIsBetter={null}
            />
          }
          changeLabel={compare.vsPrevious}
          detail={peakOn(data.tokensByDay)}
          chart={<Sparkline values={data.tokensByDay} tone="chart-2" />}
        />
        <AnalyticsKpi
          tone="chart-3"
          label={t('analytics.cards.cost')}
          value={
            totals.costUsd === null
              ? t('analytics.cards.costNone')
              : formatUsd(totals.costUsd, locale)
          }
          change={
            costDetail === 'change' ? (
              <StatChange
                {...badge}
                now={totals.costUsd}
                before={previous?.costUsd}
                higherIsBetter={false}
              />
            ) : null
          }
          changeLabel={compare.vsPrevious}
          detail={
            costDetail === 'unpriced'
              ? t('analytics.cards.unpricedDetail', {
                  tokens: formatTokens(totals.unpricedTokens, locale),
                })
              : costDetail === 'previousUnpriced'
                ? t('analytics.cards.previousUnpriced')
                : peakOn(data.costByDay)
          }
          chart={<Sparkline values={data.costByDay} tone="chart-3" />}
        />
        <AnalyticsKpi
          tone="chart-4"
          label={t('analytics.cards.sevenDay')}
          value={
            totals.sevenDayPercent === null ? (
              <span className="text-2xl text-fg-muted">{t('analytics.cards.planUnknown')}</span>
            ) : (
              <>
                {formatPoints(totals.sevenDayPercent, locale)}
                <span className="ml-1.5 text-base font-normal text-fg-muted">
                  {t('analytics.cards.planUnit')}
                </span>
              </>
            )
          }
          change={
            totals.sevenDayPercent === null ? null : (
              <StatChange
                {...badge}
                now={totals.sevenDayPercent}
                before={previous?.sevenDayPercent}
                higherIsBetter={false}
              />
            )
          }
          changeLabel={compare.vsPrevious}
          detail={
            totals.sevenDayPercent === null
              ? t('analytics.cards.planUnknownDetail')
              : t('analytics.cards.sevenDayDetail')
          }
          chart={
            totals.sevenDayPercent === null ? (
              <Sparkline values={[]} />
            ) : (
              <div className="flex h-12 items-center px-5">
                <StatBar
                  track
                  className="h-2 w-full"
                  segments={[{ share: Math.min(100, totals.sevenDayPercent), tone: 'chart-4' }]}
                />
              </div>
            )
          }
        />
      </div>
      <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-x-8 gap-y-5 rounded-lg border border-border-subtle bg-card px-5 py-4">
        <AnalyticsFigure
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
        <AnalyticsFigure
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
        <AnalyticsFigure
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
        <AnalyticsFigure
          label={t('analytics.cards.messages')}
          value={formatPoints(messages, locale, 0)}
          detail={t('analytics.models.sessions', { count: sessions })}
        />
      </dl>
    </>
  );
}
