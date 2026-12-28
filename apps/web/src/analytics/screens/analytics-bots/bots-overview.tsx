import { EmptyState, PageHeaderMeta, PageHeaderSep } from '@oppenheimer/design-system-web';
import { Bot } from '@oppenheimer/design-system-web/icons';
import { useSuspenseBotAnalytics } from '@oppenheimer/frontend-consumer/react';
import { useFeatureFlag } from '@oppenheimer/frontend-core/react';
import { ErrorAlert, formatCalendarDay, useLocale } from '@oppenheimer/frontend-web';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { BotsAutomations } from './bots-automations';
import { BotsBreakdown } from './bots-breakdown';
import { BotsCharts } from './bots-charts';
import { BotsNoBots } from './bots-no-bots';
import { BotsTiles } from './bots-tiles';
import { BotsWaiting } from './bots-waiting';
import { useBotAnalyticsQuery } from './hooks/use-bot-analytics-query';
import { botsTabState } from './lib/bots-view';

/**
 * The Bots tab: what the bots do without you, and whether it works. The
 * headline tiles, why they woke and how their turns ended, what they asked
 * you, every automation's runs, and the table by bot.
 *
 * Read under Suspense, in the screen's `QueryState`, with the range deferred:
 * a new range renders in the background and the one on screen stays until it
 * answers. A refetch that fails keeps the numbers and says so above them.
 */
export function BotsOverview() {
  const { t } = useTranslation();
  const locale = useLocale();
  const artifactsOn = useFeatureFlag('artifacts');
  const query = useDeferredValue(useBotAnalyticsQuery());
  const { data, error } = useSuspenseBotAnalytics(query);
  const from = formatCalendarDay(data.from, locale);
  const meta =
    data.days.length === 1
      ? t('analytics.periodOneDay', { from })
      : t('analytics.period', {
          from,
          to: formatCalendarDay(data.to, locale),
          days: data.days.length,
        });

  function page() {
    switch (botsTabState(data)) {
      case 'measured':
        return (
          <>
            <BotsTiles data={data} locale={locale} artifactsOn={artifactsOn} />
            <BotsCharts data={data} locale={locale} />
            <BotsWaiting data={data} locale={locale} />
            <BotsAutomations data={data} locale={locale} />
            <BotsBreakdown data={data} locale={locale} />
          </>
        );
      case 'noBots':
        return <BotsNoBots />;
      default:
        return (
          <EmptyState>
            <EmptyState.Header>
              <EmptyState.Media variant="icon">
                <Bot />
              </EmptyState.Media>
              <EmptyState.Title>{t('analytics.bots.empty.title')}</EmptyState.Title>
              <EmptyState.Description>
                {t('analytics.bots.empty.description')}
              </EmptyState.Description>
            </EmptyState.Header>
          </EmptyState>
        );
    }
  }

  return (
    <>
      <PageHeaderMeta indent={false}>
        <span className="figures">{meta}</span>
        <PageHeaderSep />
        <span>{t('analytics.bots.periodNote')}</span>
      </PageHeaderMeta>
      <ErrorAlert error={error} fallback={t('analytics.bots.loadFailed')} />
      {page()}
    </>
  );
}
