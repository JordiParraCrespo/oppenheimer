import { BarList, Panel, RingChart } from '@oppenheimer/design-system-web';
import {
  type AnalyticsSourceFigures,
  cacheHitRate,
  messageTokens,
} from '@oppenheimer/frontend-consumer';
import { formatTokens, shareOf } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { percentOf } from '../../lib/ai-figures';
import { AnalyticsFigure } from './analytics-figure';

/**
 * Whether the tokens were spent well: how much of the input came from the
 * cache as a ring, split by source once both measured one, and what a
 * session's model response read and wrote on average, part by part. A bot's
 * chat message is a different unit, so it is not averaged in; the headline's
 * Messages tile counts them. A figure with nothing to measure says so.
 */
export function AnalyticsEfficiency({
  sessions,
  bots,
  locale,
}: {
  sessions: AnalyticsSourceFigures;
  /** Null when a picked project left the bots out. */
  bots: AnalyticsSourceFigures | null;
  locale: string;
}) {
  const { t } = useTranslation();
  const hit = cacheHitRate(sessions, bots);
  const sessionsHit = cacheHitRate(sessions);
  const botsHit = cacheHitRate(bots);
  const message = messageTokens(sessions);
  const percent = (share: number) => t('analytics.ai.percent', { value: percentOf(share) });
  const parts = message
    ? [
        { key: 'cached' as const, tokens: message.cached },
        { key: 'fresh' as const, tokens: message.fresh },
        { key: 'written' as const, tokens: message.written },
        { key: 'output' as const, tokens: message.output },
      ].filter((part) => part.tokens > 0)
    : [];

  if (hit === null && message === null) {
    return (
      <Panel title={t('analytics.ai.efficiency.title')}>
        <p className="m-0 text-sm text-fg-muted">{t('analytics.ai.efficiency.none')}</p>
      </Panel>
    );
  }

  return (
    <Panel title={t('analytics.ai.efficiency.title')}>
      <div className="flex flex-1 flex-wrap items-center gap-x-8 gap-y-5">
        {hit === null ? null : (
          <div className="flex w-37 flex-col items-center gap-3 text-center max-sm:w-full">
            <RingChart
              segments={[
                {
                  key: 'cached',
                  label: t('analytics.ai.efficiency.part.cached'),
                  value: hit,
                  tone: 'chart-1' as const,
                },
                {
                  key: 'rest',
                  label: t('analytics.ai.efficiency.restOfInput'),
                  value: 1 - hit,
                  tone: 'muted' as const,
                },
              ].filter((segment) => segment.value > 0)}
              value={percent(hit)}
              label={t('analytics.ai.efficiency.cacheHits')}
            />
            <p className="m-0 text-xs whitespace-nowrap text-fg-muted">
              {sessionsHit !== null && botsHit !== null
                ? t('analytics.ai.split', {
                    sessions: percent(sessionsHit),
                    bots: percent(botsHit),
                  })
                : t('analytics.ai.efficiency.shareOfInput')}
            </p>
          </div>
        )}
        <div className="flex min-w-[200px] flex-1 flex-col gap-4">
          <dl className="m-0">
            <AnalyticsFigure
              size="lg"
              label={t('analytics.ai.efficiency.perMessage')}
              value={
                message
                  ? formatTokens(Math.round(message.total), locale)
                  : t('analytics.ai.efficiency.notMeasured')
              }
              detail={t('analytics.ai.efficiency.perMessageDetail')}
            />
          </dl>
          {message ? (
            <BarList
              rows={parts.map((part) => ({
                key: part.key,
                label: t(`analytics.ai.efficiency.part.${part.key}`),
                value: formatTokens(Math.round(part.tokens), locale),
                share: shareOf(part.tokens, message.total),
              }))}
            />
          ) : null}
        </div>
      </div>
    </Panel>
  );
}
