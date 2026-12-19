import { describe, expect, it } from 'vitest';
import {
  chargeOn,
  chargesBetween,
  isRunning,
  monthlyCents,
  nextRenewal,
  type SubscriptionTerms,
} from '../renewals.js';

const plan = (over: Partial<SubscriptionTerms> = {}): SubscriptionTerms => ({
  priceCents: 20_000,
  cycle: 'monthly',
  startedOn: '2026-01-31',
  endsOn: null,
  ...over,
});

describe('chargeOn', () => {
  it('falls on the last day of a shorter month and goes back to the 31st after it', () => {
    expect([1, 2, 3].map((index) => chargeOn(plan(), index))).toEqual([
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
  });

  it('renews a yearly plan started on 29 February on the 28th in a common year', () => {
    expect(chargeOn(plan({ cycle: 'yearly', startedOn: '2028-02-29' }), 1)).toBe('2029-02-28');
  });

  it('crosses into the next year', () => {
    expect(chargeOn(plan({ startedOn: '2026-11-15' }), 2)).toBe('2027-01-15');
  });
});

describe('chargesBetween', () => {
  it('lists each charge in the range, both ends included', () => {
    expect(chargesBetween(plan({ startedOn: '2025-06-13' }), '2026-11-13', '2026-12-13')).toEqual([
      '2026-11-13',
      '2026-12-13',
    ]);
  });

  it('counts no renewal on or after a cancelled plan’s last day, but always its first charge', () => {
    const cancelled = plan({ startedOn: '2026-10-05', endsOn: '2026-11-05' });
    expect(chargesBetween(cancelled, '2026-01-01', '2026-12-31')).toEqual(['2026-10-05']);
  });

  it('counts nothing before the plan started', () => {
    expect(chargesBetween(plan({ startedOn: '2026-12-10' }), '2026-11-01', '2026-12-09')).toEqual(
      [],
    );
  });
});

describe('nextRenewal', () => {
  it('is today when the plan charges today', () => {
    expect(nextRenewal(plan({ startedOn: '2026-03-19' }), '2026-12-19')).toBe('2026-12-19');
  });

  it('is the next month’s day once this month’s has passed', () => {
    expect(nextRenewal(plan({ startedOn: '2026-03-10' }), '2026-12-19')).toBe('2027-01-10');
  });

  it('is the first charge when the plan starts later', () => {
    expect(nextRenewal(plan({ startedOn: '2027-02-01' }), '2026-12-19')).toBe('2027-02-01');
  });

  it('is none once a cancelled plan has no charge left', () => {
    expect(
      nextRenewal(plan({ startedOn: '2026-03-10', endsOn: '2027-01-09' }), '2026-12-19'),
    ).toBeNull();
  });
});

describe('monthlyCents and isRunning', () => {
  it('spreads a yearly price over twelve months', () => {
    expect(monthlyCents({ priceCents: 24_000, cycle: 'yearly' })).toBe(2_000);
  });

  it('runs from the first charge through the last day', () => {
    const cancelled = plan({ startedOn: '2026-10-05', endsOn: '2026-12-19' });
    expect(isRunning(cancelled, '2026-12-19')).toBe(true);
    expect(isRunning(cancelled, '2026-12-20')).toBe(false);
    expect(isRunning(plan({ startedOn: '2026-12-20' }), '2026-12-19')).toBe(false);
  });
});
