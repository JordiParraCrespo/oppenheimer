import type { SubscriptionCycle } from '../schemas/subscription.schema.js';

/** What a renewal is computed from: a plan's price, its cycle and its dates. */
export interface SubscriptionTerms {
  priceCents: number;
  cycle: SubscriptionCycle;
  /** `YYYY-MM-DD`: the first charge, which every renewal is counted from. */
  startedOn: string;
  /** `YYYY-MM-DD`: the last day of a cancelled plan; no renewal falls on or after it. */
  endsOn: string | null;
}

const MONTHS: Record<SubscriptionCycle, number> = { monthly: 1, yearly: 12 };

function parts(day: string): [number, number, number] {
  const [year, month, date] = day.split('-').map(Number);
  return [year, month, date];
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function format(year: number, month: number, date: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
}

/**
 * The `index`-th charge: the first charge's day of the month, `index` cycles
 * on. A day the month lacks falls on its last day (a plan started on the 31st
 * renews on 30 April and 28 or 29 February), and the next month goes back to
 * the 31st: each charge is counted from the first, never from the one before.
 */
export function chargeOn(terms: Pick<SubscriptionTerms, 'cycle' | 'startedOn'>, index: number) {
  const [year, month, date] = parts(terms.startedOn);
  const months = month - 1 + index * MONTHS[terms.cycle];
  const toYear = year + Math.floor(months / 12);
  const toMonth = (months % 12) + 1;
  return format(toYear, toMonth, Math.min(date, daysInMonth(toYear, toMonth)));
}

function charged(terms: SubscriptionTerms, index: number, day: string): boolean {
  return index === 0 || terms.endsOn === null || day < terms.endsOn;
}

/** How many whole cycles from the first charge's month to `day`'s month, at least 0. */
function cyclesBefore(terms: SubscriptionTerms, day: string): number {
  const [fromYear, fromMonth] = parts(terms.startedOn);
  const [toYear, toMonth] = parts(day);
  const months = (toYear - fromYear) * 12 + (toMonth - fromMonth);
  return Math.max(0, Math.floor(months / MONTHS[terms.cycle]) - 1);
}

/** The days a plan charged or will charge between two days, both included, in order. */
export function chargesBetween(terms: SubscriptionTerms, from: string, to: string): string[] {
  const days: string[] = [];
  if (to < from) return days;
  for (let index = cyclesBefore(terms, from); ; index++) {
    const day = chargeOn(terms, index);
    if (day > to || !charged(terms, index, day)) break;
    if (day >= from) days.push(day);
  }
  return days;
}

/** The next charge on or after `today`, or null for a cancelled plan with none left. */
export function nextRenewal(terms: SubscriptionTerms, today: string): string | null {
  for (let index = cyclesBefore(terms, today); ; index++) {
    const day = chargeOn(terms, index);
    if (!charged(terms, index, day)) return null;
    if (day >= today) return day;
  }
}

/** Whether the plan runs on `today`: started, and not past its last day. */
export function isRunning(terms: SubscriptionTerms, today: string): boolean {
  return terms.startedOn <= today && (terms.endsOn === null || terms.endsOn >= today);
}

/** The plan's price a month, a yearly one spread over twelve, in minor units. */
export function monthlyCents(terms: Pick<SubscriptionTerms, 'priceCents' | 'cycle'>): number {
  return terms.cycle === 'monthly' ? terms.priceCents : Math.round(terms.priceCents / 12);
}
