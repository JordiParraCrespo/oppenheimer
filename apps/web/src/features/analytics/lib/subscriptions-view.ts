import type { SubscriptionEntity, SubscriptionInput } from '@oppenheimer/frontend-consumer';
import {
  chargesBetween,
  isRunning,
  monthlyCents,
  nextRenewal,
} from '@oppenheimer/shared/subscriptions';

/** An amount in one currency, in minor units. Plans in two currencies are never summed together. */
export interface Money {
  currency: string;
  cents: number;
}

/** Where a plan stands today. */
export type SubscriptionStatus = 'renews' | 'ends' | 'ended' | 'upcoming';

export interface SubscriptionRow {
  subscription: SubscriptionEntity;
  status: SubscriptionStatus;
  /** The next charge on or after today; null once a cancelled plan has none left. */
  renewsOn: string | null;
  /** What it charged in the range, in its own currency. */
  spentCents: number;
  /** Its price a month, a yearly one spread over twelve. */
  monthlyCents: number;
}

export interface SubscriptionsView {
  rows: SubscriptionRow[];
  /** What the plans charged in the range, a line per currency, the largest first. */
  spent: Money[];
  /** What the plans running today cost a month, a line per currency. */
  monthly: Money[];
  /** The soonest charge on or after today. */
  next: SubscriptionRow | null;
  /** The running plans' price over the range's days, in US cents, for set against API prices. */
  usdForDays: number;
}

const DAYS_A_MONTH = 365.25 / 12;

function statusOf(subscription: SubscriptionEntity, today: string): SubscriptionStatus {
  if (subscription.startedOn > today) return 'upcoming';
  if (!isRunning(subscription, today)) return 'ended';
  return subscription.endsOn === null ? 'renews' : 'ends';
}

function sumByCurrency(amounts: readonly Money[]): Money[] {
  const totals = new Map<string, number>();
  for (const { currency, cents } of amounts) {
    totals.set(currency, (totals.get(currency) ?? 0) + cents);
  }
  return [...totals]
    .map(([currency, cents]) => ({ currency, cents }))
    .filter((money) => money.cents > 0)
    .sort((a, b) => b.cents - a.cents || a.currency.localeCompare(b.currency));
}

/**
 * What the plans cost over `days` and today: a row per plan (running ones by
 * their next charge, then upcoming, then ended), what they charged in the range,
 * what the running ones cost a month, and the soonest renewal.
 */
export function subscriptionsView(
  subscriptions: readonly SubscriptionEntity[],
  days: { from: string; to: string },
  today: string,
): SubscriptionsView {
  const order: Record<SubscriptionStatus, number> = { renews: 0, ends: 0, upcoming: 1, ended: 2 };
  const rows = subscriptions
    .map((subscription) => ({
      subscription,
      status: statusOf(subscription, today),
      renewsOn: nextRenewal(subscription, today),
      spentCents: chargesBetween(subscription, days.from, days.to).length * subscription.priceCents,
      monthlyCents: monthlyCents(subscription),
    }))
    .sort(
      (a, b) =>
        order[a.status] - order[b.status] ||
        (a.renewsOn ?? '9999').localeCompare(b.renewsOn ?? '9999') ||
        a.subscription.name.localeCompare(b.subscription.name),
    );
  const running = rows.filter((row) => isRunning(row.subscription, today));
  const spanDays =
    (Date.parse(`${days.to}T00:00:00Z`) - Date.parse(`${days.from}T00:00:00Z`)) / 86_400_000 + 1;
  const next =
    rows
      .filter((row) => row.renewsOn !== null)
      .sort((a, b) => (a.renewsOn ?? '').localeCompare(b.renewsOn ?? ''))[0] ?? null;
  return {
    rows,
    spent: sumByCurrency(
      rows.map((row) => ({ currency: row.subscription.currency, cents: row.spentCents })),
    ),
    monthly: sumByCurrency(
      running.map((row) => ({ currency: row.subscription.currency, cents: row.monthlyCents })),
    ),
    next,
    usdForDays: Math.round(
      running
        .filter((row) => row.subscription.currency === 'USD')
        .reduce((sum, row) => sum + row.monthlyCents, 0) *
        (spanDays / DAYS_A_MONTH),
    ),
  };
}

/** An amount in its currency, in the reader's locale; cents only when there are some. */
export function formatMoney(money: Money, locale: string): string {
  const whole = money.cents % 100 === 0;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: money.currency,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2,
    }).format(money.cents / 100);
  } catch {
    return `${(money.cents / 100).toFixed(whole ? 0 : 2)} ${money.currency}`;
  }
}

/** Several currencies' amounts on one line, the largest first. */
export function formatMoneys(amounts: readonly Money[], locale: string): string {
  return amounts.map((money) => formatMoney(money, locale)).join(' + ');
}

/** A price typed as `200`, `19.99` or `19,99`, in minor units; NaN when it is not a price. */
export function centsOf(text: string): number {
  const trimmed = text.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return Number.NaN;
  return Math.round(Number(trimmed) * 100);
}

/** Minor units as the price field shows them: `200`, `19.99`. */
export function priceText(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

/**
 * The fields the person changed against the plan the dialog opened on, so a
 * save does not put back what another device changed since.
 */
export function editsOf(
  opened: SubscriptionEntity,
  values: SubscriptionInput,
): Partial<SubscriptionInput> {
  const next = { ...values, endsOn: values.endsOn ?? null };
  const edits: Partial<SubscriptionInput> = {};
  for (const key of Object.keys(next) as (keyof SubscriptionInput)[]) {
    if (next[key] !== opened[key]) Object.assign(edits, { [key]: next[key] });
  }
  return edits;
}

/** A renewal can be a year away: "Dec 17" alone would read as last week, so another year's day shows its year. */
export function dayStyle(day: string, today: string): 'short' | 'shortWithYear' {
  return day.slice(0, 4) === today.slice(0, 4) ? 'short' : 'shortWithYear';
}
