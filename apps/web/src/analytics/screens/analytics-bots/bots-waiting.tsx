import { BarList, Link, Panel } from '@oppenheimer/design-system-web';
import type { BotAnalytics, BotAnalyticsWaiting } from '@oppenheimer/frontend-consumer';
import { formatPoints } from '@oppenheimer/frontend-web';
import { Link as RouterLink } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { shareOf } from '../../lib/analytics-view';
import { formatMs } from './lib/bots-view';

/** A question and a form are answered, not approved: they share their lines. */
const ANSWERED_KEYS = {
  decided: 'analytics.bots.waiting.answeredDetail',
  undecided: 'analytics.bots.waiting.answeredUndecided',
} as const;

/** The line under a row, by the card's kind and whether you decided any of them. */
const DETAIL_KEYS = {
  approval: {
    decided: 'analytics.bots.waiting.detail',
    undecided: 'analytics.bots.waiting.detailUndecided',
  },
  question: ANSWERED_KEYS,
  form: ANSWERED_KEYS,
} as const satisfies Record<BotAnalyticsWaiting['kind'], { decided: string; undecided: string }>;

/**
 * What the bots asked you, by bot and tool, most asked first: how often, the
 * share approved and how long you took to decide (median and p75). A
 * permission approved every time is named a candidate for auto, with the way
 * to the bot's permissions, where that is set.
 */
export function BotsWaiting({ data, locale }: { data: BotAnalytics; locale: string }) {
  const { t } = useTranslation();
  const { totals } = data;
  const asked = data.waiting.reduce((sum, row) => sum + row.asked, 0);
  const time = (ms: number | null) =>
    ms === null ? t('analytics.bots.waiting.notDecided') : formatMs(ms, locale);
  const count = (value: number) => formatPoints(value, locale, 0);
  const detail = (row: BotAnalyticsWaiting) => {
    const keys = DETAIL_KEYS[row.kind];
    const figures = t(row.medianDecideMs === null ? keys.undecided : keys.decided, {
      approved: count(row.approved),
      decided: count(row.decided),
      median: time(row.medianDecideMs),
      p75: time(row.p75DecideMs),
    });
    if (!row.alwaysApproved) return figures;
    return (
      <span className="flex flex-col gap-0.5">
        <span>{figures}</span>
        <span>
          {t('analytics.bots.waiting.candidate')}{' '}
          <Link
            render={
              <RouterLink to="/bots/$botId/settings/permissions" params={{ botId: row.botId }} />
            }
          >
            {t('analytics.bots.waiting.permissions')}
          </Link>
        </span>
      </span>
    );
  };

  return (
    <Panel
      title={t('analytics.bots.waiting.title')}
      meta={
        totals.decideMedianMs === null || totals.decideP75Ms === null ? undefined : (
          <span className="figures text-xs text-fg-muted">
            {t('analytics.bots.waiting.meta', {
              median: formatMs(totals.decideMedianMs, locale),
              p75: formatMs(totals.decideP75Ms, locale),
            })}
          </span>
        )
      }
    >
      {data.waiting.length ? (
        <BarList
          rows={data.waiting.map((row) => ({
            key: `${row.botId}:${row.kind}:${row.tool}`,
            label: (
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="truncate font-mono text-[12.5px]">{row.tool}</span>
                <span className="truncate text-fg-muted">
                  {row.botName ?? t('analytics.bots.waiting.unnamedBot')}
                </span>
              </span>
            ),
            value: t('analytics.bots.waiting.asked', { count: row.asked }),
            share: shareOf(row.asked, asked),
            detail: detail(row),
          }))}
        />
      ) : (
        <p className="m-0 text-sm text-fg-muted">{t('analytics.bots.waiting.none')}</p>
      )}
    </Panel>
  );
}
