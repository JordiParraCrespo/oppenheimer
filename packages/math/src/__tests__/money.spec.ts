import { describe, expect, it } from 'vitest';
import { CURRENCY_MINOR_UNITS, MathError, type MathErrorReason, Money, minorUnits } from '../index';

function reasonOf(run: () => unknown): MathErrorReason | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof MathError) return error.reason;
    throw error;
  }
  return undefined;
}

describe('Money knows each currency’s minor unit', () => {
  it.each([
    ['JPY', 0, '100', '100'],
    ['KRW', 0, '-5', '-5'],
    ['EUR', 2, '1.5', '1.50'],
    ['USD', 2, '0', '0.00'],
    ['KWD', 3, '1.5', '1.500'],
    ['BHD', 3, '-0.001', '-0.001'],
    ['CLF', 4, '1', '1.0000'],
  ])('%s carries %i digits', (currency, units, amount, emitted) => {
    expect(minorUnits(currency)).toBe(units);
    const money = Money.of(amount, currency);
    expect(money.scale).toBe(units);
    expect(money.amount).toBe(emitted);
    expect(money.toJSON()).toEqual({ amount: emitted, currency });
  });

  it('holds only three-letter codes with 0, 2, 3 or 4 digits', () => {
    expect(CURRENCY_MINOR_UNITS.size).toBeGreaterThan(150);
    for (const [code, units] of CURRENCY_MINOR_UNITS) {
      expect(code).toMatch(/^[A-Z]{3}$/);
      expect([0, 2, 3, 4]).toContain(units);
    }
  });

  it.each(['eur', 'EURO', 'XAU', 'XDR', 'ABC', '', 'BGN'])('rejects the code %j', (currency) => {
    expect(reasonOf(() => Money.of('1', currency))).toBe('unknown_currency');
  });

  it('rejects a malformed amount', () => {
    for (const amount of ['1,50', '€1', '1e2', ' 1', '.5', 'NaN']) {
      expect(reasonOf(() => Money.of(amount, 'EUR'))).toBe('invalid_decimal');
    }
    expect(reasonOf(() => Money.of(1.5 as never, 'EUR'))).toBe('invalid_decimal');
  });

  it('round-trips through JSON', () => {
    const money = Money.of('1234567890123456789012345.67', 'EUR');
    expect(Money.fromJSON(JSON.parse(JSON.stringify(money))).equals(money)).toBe(true);
    expect(reasonOf(() => Money.fromJSON(null as never))).toBe('unknown_currency');
  });
});

describe('Money never mixes currencies', () => {
  const eur = Money.of('1', 'EUR');
  const usd = Money.of('1', 'USD');

  it.each([
    ['add', () => eur.add(usd)],
    ['subtract', () => eur.subtract(usd)],
    ['compare', () => eur.compare(usd)],
    ['equals', () => eur.equals(usd)],
  ])('rejects %s across currencies', (_name, run) => {
    expect(reasonOf(run)).toBe('currency_mismatch');
  });

  it('rejects a value that is not Money', () => {
    expect(reasonOf(() => eur.add({ amount: '1', currency: 'EUR' } as never))).toBe(
      'currency_mismatch',
    );
  });
});

describe('Money adds and multiplies exactly', () => {
  it('adds and subtracts in the minor unit', () => {
    expect(Money.of('0.1', 'EUR').add(Money.of('0.2', 'EUR')).amount).toBe('0.30');
    expect(Money.of('1', 'KWD').subtract(Money.of('1.001', 'KWD')).amount).toBe('-0.001');
    expect(Money.of('100', 'JPY').add(Money.of('-100', 'JPY')).amount).toBe('0');
  });

  it('keeps a product exact until it is rounded', () => {
    const vat = Money.of('19.99', 'EUR').multiply('0.07');
    expect(vat.amount).toBe('1.3993');
    expect(vat.isRounded()).toBe(false);
    expect(vat.round({ rounding: 'half-even' }).amount).toBe('1.40');
    expect(vat.round({ rounding: 'down' }).isRounded()).toBe(true);
  });

  it('keeps a huge amount whole', () => {
    const huge = Money.of('999999999999999999999999999999.99', 'USD');
    expect(huge.add(Money.of('0.01', 'USD')).amount).toBe('1000000000000000000000000000000.00');
    expect(huge.multiply('3').amount).toBe('2999999999999999999999999999999.97');
  });

  it('keeps a tiny product exact and rounds it to zero only when asked', () => {
    const tiny = Money.of('0.01', 'EUR').multiply('0.000000001');
    expect(tiny.amount).toBe('0.00000000001');
    expect(tiny.isZero()).toBe(false);
    expect(tiny.round({ rounding: 'half-up' }).amount).toBe('0.00');
    expect(tiny.round({ rounding: 'up' }).amount).toBe('0.01');
  });
});

describe('Money refuses a result BigNumber cannot hold', () => {
  const ZEROS = '0'.repeat(100_000);

  it('throws out_of_range rather than an amount of "Infinity"', () => {
    const factor = `1${ZEROS}`;
    let money = Money.of('1', 'EUR');
    const run = () => {
      for (let i = 0; i < 11; i++) money = money.multiply(factor);
    };
    expect(reasonOf(run)).toBe('out_of_range');
    expect(money.isZero()).toBe(false);
  });

  it('throws out_of_range rather than a product silently zero', () => {
    const factor = `0.${ZEROS}1`;
    let money = Money.of('1', 'EUR');
    const run = () => {
      for (let i = 0; i < 11; i++) money = money.multiply(factor);
    };
    expect(reasonOf(run)).toBe('out_of_range');
  });

  it('throws out_of_range rather than a difference silently zero', () => {
    const edge = `0.${'0'.repeat(999_999)}1`;
    const near = Money.of(`${edge}1`, 'EUR');
    expect(reasonOf(() => near.subtract(Money.of(edge, 'EUR')))).toBe('out_of_range');
    expect(reasonOf(() => near.add(Money.of(`-${edge}`, 'EUR')))).toBe('out_of_range');
    expect(near.subtract(near).isZero()).toBe(true);
  });
});

describe('Money divides only with an explicit rounding, to its minor unit', () => {
  it.each([
    ['JPY', '100', '3', '33'],
    ['EUR', '100', '3', '33.33'],
    ['KWD', '100', '3', '33.333'],
    ['EUR', '-10', '4', '-2.50'],
  ])('%s %s / %s is %s', (currency, amount, divisor, quotient) => {
    expect(Money.of(amount, currency).divide(divisor, { rounding: 'half-even' }).amount).toBe(
      quotient,
    );
  });

  it('rounds a tie by the mode named', () => {
    const cents = Money.of('0.05', 'EUR');
    expect(cents.divide('2', { rounding: 'half-up' }).amount).toBe('0.03');
    expect(cents.divide('2', { rounding: 'half-even' }).amount).toBe('0.02');
    expect(cents.divide('-2', { rounding: 'floor' }).amount).toBe('-0.03');
  });

  it('rejects a zero divisor and a missing rounding', () => {
    const eur = Money.of('1', 'EUR');
    expect(reasonOf(() => eur.divide('0', { rounding: 'half-up' }))).toBe('division_by_zero');
    expect(reasonOf(() => eur.divide('0.00', { rounding: 'half-up' }))).toBe('division_by_zero');
    expect(reasonOf(() => eur.divide('2', undefined as never))).toBe('invalid_rounding');
    expect(reasonOf(() => eur.round({} as never))).toBe('invalid_rounding');
    expect(reasonOf(() => eur.divide('2,5', { rounding: 'half-up' }))).toBe('invalid_decimal');
  });
});

describe('Money compares in one currency', () => {
  it('orders amounts and reads signs', () => {
    expect(Money.of('1.5', 'EUR').equals(Money.of('1.50', 'EUR'))).toBe(true);
    expect(Money.of('-1', 'EUR').compare(Money.zero('EUR'))).toBe(-1);
    expect(Money.of('-0', 'EUR').isNegative()).toBe(false);
    expect(Money.of('-0', 'EUR').amount).toBe('0.00');
    expect(Money.of('5', 'EUR').negate().toString()).toBe('-5.00 EUR');
  });
});
