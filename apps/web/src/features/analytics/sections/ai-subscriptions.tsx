import {
  Button,
  EmptyState,
  FigureTable,
  FigureTableCell,
  FigureTableHead,
  FigureTableLabel,
  FigureTableRow,
  KpiGrid,
  Panel,
} from '@oppenheimer/design-system-web';
import { CreditCard, Plus } from '@oppenheimer/design-system-web/icons';
import type { SubscriptionEntity } from '@oppenheimer/frontend-consumer';
import {
  useSuspenseAnalytics,
  useSuspenseSubscriptions,
} from '@oppenheimer/frontend-consumer/react';
import {
  ErrorAlert,
  formatCalendarDay,
  formatPoints,
  formatUsd,
  useLocale,
} from '@oppenheimer/frontend-web';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnalyticsTile } from '../components/analytics-tile';
import { SubscriptionRowMenu } from '../components/subscription-row-menu';
import { RemoveSubscriptionDialog } from '../dialogs/remove-subscription';
import { SubscriptionDialog } from '../dialogs/subscription-dialog';
import { useAnalyticsQuery } from '../hooks/use-analytics-query';
import { useAnalyticsRange } from '../hooks/use-analytics-view';
import { SUBSCRIPTION_FIGURES as FIGURES } from '../lib/kpi-figures';
import {
  dayStyle,
  formatMoney,
  formatMoneys,
  type SubscriptionRow,
  subscriptionsView,
} from '../lib/subscriptions-view';
import { AiPageMeta } from './ai-page-meta';

type Open = { kind: 'add' } | { kind: 'edit' | 'remove'; subscription: SubscriptionEntity } | null;

/**
 * AI's Subscriptions page: the paid plans the person keeps, entered by hand.
 * The tiles (what they charged in the range, what the running ones cost a
 * month, the next renewal, and what the sessions and bots used at API prices
 * against the plans' price over the same days), then a row per plan. A plan
 * is the workspace's, not a project's, so a picked project narrows only the
 * API-price figure.
 */
export function AiSubscriptions() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { today } = useAnalyticsRange();
  const query = useDeferredValue(useAnalyticsQuery());
  const { data: subscriptions, error } = useSuspenseSubscriptions();
  const { data: analytics } = useSuspenseAnalytics(query);
  const [open, setOpen] = useState<Open>(null);
  const view = subscriptionsView(subscriptions, query, today);
  const day = (value: string) => formatCalendarDay(value, locale, dayStyle(value, today));
  const none = t('analytics.table.none');
  const apiCost = analytics.totals.costUsd;
  const measured = apiCost !== null && apiCost > 0 && view.usdForDays > 0;
  const plansUsd = view.usdForDays / 100;

  const statusOf = (row: SubscriptionRow) =>
    row.status === 'ends' && row.subscription.endsOn
      ? t('analytics.ai.subscriptions.status.ends', { date: day(row.subscription.endsOn) })
      : row.status === 'upcoming'
        ? t('analytics.ai.subscriptions.status.upcoming', {
            date: day(row.subscription.startedOn),
          })
        : t('analytics.ai.subscriptions.status.ended');

  const add = (
    <Button size="sm" variant="secondary" onClick={() => setOpen({ kind: 'add' })}>
      <Plus />
      {t('analytics.ai.subscriptions.addButton')}
    </Button>
  );

  return (
    <>
      <AiPageMeta
        from={analytics.from}
        to={analytics.to}
        days={analytics.days.length}
        projectId={query.projectId}
      />
      <ErrorAlert error={error} fallback={t('analytics.ai.subscriptions.loadFailed')} />
      {subscriptions.length === 0 ? (
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Media variant="icon">
              <CreditCard />
            </EmptyState.Media>
            <EmptyState.Title>{t('analytics.ai.subscriptions.emptyTitle')}</EmptyState.Title>
            <EmptyState.Description>
              {t('analytics.ai.subscriptions.emptyDescription')}
            </EmptyState.Description>
          </EmptyState.Header>
          <EmptyState.Content>{add}</EmptyState.Content>
        </EmptyState>
      ) : (
        <>
          <KpiGrid>
            <AnalyticsTile
              figure={FIGURES.spent}
              value={
                view.spent.length
                  ? formatMoneys(view.spent, locale)
                  : t('analytics.ai.subscriptions.nothing')
              }
              detail={t('analytics.ai.subscriptions.spentDetail', { count: analytics.days.length })}
            />
            <AnalyticsTile
              figure={FIGURES.monthly}
              value={
                view.monthly.length
                  ? formatMoneys(view.monthly, locale)
                  : t('analytics.ai.subscriptions.nothing')
              }
              detail={t('analytics.ai.subscriptions.monthlyDetail', {
                count: view.rows.filter((row) => row.status === 'renews' || row.status === 'ends')
                  .length,
              })}
            />
            <AnalyticsTile
              figure={FIGURES.next}
              value={
                view.next?.renewsOn
                  ? day(view.next.renewsOn)
                  : t('analytics.ai.subscriptions.noRenewal')
              }
              detail={
                view.next
                  ? `${view.next.subscription.name} · ${formatMoney({ currency: view.next.subscription.currency, cents: view.next.subscription.priceCents }, locale)}`
                  : undefined
              }
            />
            <AnalyticsTile
              figure={FIGURES.value}
              value={
                !measured
                  ? t('analytics.ai.efficiency.notMeasured')
                  : t('analytics.ai.subscriptions.times', {
                      value: formatPoints((apiCost ?? 0) / plansUsd, locale, 1),
                    })
              }
              detail={
                !measured
                  ? t('analytics.ai.subscriptions.valueNone')
                  : t('analytics.ai.subscriptions.valueDetail', {
                      api: formatUsd(apiCost ?? 0, locale),
                      plans: formatUsd(plansUsd, locale),
                    })
              }
            />
          </KpiGrid>
          <Panel title={t('analytics.ai.subscriptions.tableTitle')} meta={add}>
            <FigureTable>
              <FigureTableHead>
                <FigureTableLabel>{t('analytics.ai.subscriptions.column.plan')}</FigureTableLabel>
                <FigureTableCell className="w-28">
                  {t('analytics.ai.subscriptions.column.price')}
                </FigureTableCell>
                <FigureTableCell from="md" className="w-24">
                  {t('analytics.ai.subscriptions.column.spent')}
                </FigureTableCell>
                <FigureTableCell from="lg" className="w-28">
                  {t('analytics.ai.subscriptions.column.renews')}
                </FigureTableCell>
                <FigureTableCell
                  className="w-8"
                  aria-label={t('analytics.ai.subscriptions.column.actions')}
                />
              </FigureTableHead>
              {view.rows.map((row) => {
                const { subscription } = row;
                const money = { currency: subscription.currency, cents: subscription.priceCents };
                return (
                  <FigureTableRow
                    key={subscription.id}
                    className={row.status === 'ended' ? 'text-fg-muted' : undefined}
                  >
                    <FigureTableLabel>
                      {subscription.name}
                      {row.status === 'renews' ? null : (
                        <span className="ml-2 text-xs text-fg-subtle">{statusOf(row)}</span>
                      )}
                    </FigureTableLabel>
                    <FigureTableCell className="w-28">
                      {t(`analytics.ai.subscriptions.per.${subscription.cycle}`, {
                        price: formatMoney(money, locale),
                      })}
                    </FigureTableCell>
                    <FigureTableCell from="md" className="w-24">
                      {row.spentCents
                        ? formatMoney({ ...money, cents: row.spentCents }, locale)
                        : none}
                    </FigureTableCell>
                    <FigureTableCell from="lg" className="w-28">
                      {row.renewsOn ? day(row.renewsOn) : none}
                    </FigureTableCell>
                    <FigureTableCell className="w-8">
                      <SubscriptionRowMenu
                        name={subscription.name}
                        onEdit={() => setOpen({ kind: 'edit', subscription })}
                        onRemove={() => setOpen({ kind: 'remove', subscription })}
                      />
                    </FigureTableCell>
                  </FigureTableRow>
                );
              })}
            </FigureTable>
          </Panel>
        </>
      )}
      {open?.kind === 'add' ? (
        <SubscriptionDialog today={today} onClose={() => setOpen(null)} />
      ) : null}
      {open?.kind === 'edit' ? (
        <SubscriptionDialog
          subscription={open.subscription}
          today={today}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open?.kind === 'remove' ? (
        <RemoveSubscriptionDialog subscription={open.subscription} onClose={() => setOpen(null)} />
      ) : null}
    </>
  );
}
