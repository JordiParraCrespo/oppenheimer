import { describe, expect, it } from 'vitest';
import { MathError, type MathErrorReason, Money } from '../index';

function reasonOf(run: () => unknown): MathErrorReason | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof MathError) return error.reason;
    throw error;
  }
  return undefined;
}

describe('Money converts to and from integer minor units exactly', () => {
  it.each([
    ['JPY', '1234', '1234', '1234'],
    ['EUR', '1234', '12.34', '1234'],
    ['EUR', '5', '0.05', '5'],
    ['KWD', '1234', '1.234', '1234'],
    ['KWD', '-7', '-0.007', '-7'],
    ['CLF', '12345', '1.2345', '12345'],
    ['CLF', '1', '0.0001', '1'],
    ['USD', '-150', '-1.50', '-150'],
    ['USD', '0', '0.00', '0'],
    ['USD', '-0', '0.00', '0'],
    ['JPY', '0', '0', '0'],
  ])('%s %s minor units is %s and back as %s', (currency, minor, amount, back) => {
    const money = Money.fromMinorUnits(minor, currency);
    expect(money.currency).toBe(currency);
    expect(money.amount).toBe(amount);
    expect(money.toMinorUnits()).toBe(back);
  });

  it('keeps every digit past 2^53', () => {
    const past = '9007199254740993';
    expect(Money.fromMinorUnits(past, 'EUR').amount).toBe('90071992547409.93');
    expect(Money.fromMinorUnits(past, 'EUR').toMinorUnits()).toBe(past);
    expect(Money.fromMinorUnits(`-${past}`, 'KWD').amount).toBe('-9007199254740.993');
    const huge = `${'9'.repeat(40)}1`;
    expect(Money.fromMinorUnits(huge, 'CLF').toMinorUnits()).toBe(huge);
    expect(Money.of('90071992547409.93', 'EUR').toMinorUnits()).toBe(past);
  });

  it('writes an amount in minor units whatever trailing zeros it was given', () => {
    expect(Money.of('1.5', 'EUR').toMinorUnits()).toBe('150');
    expect(Money.of('1.500', 'EUR').toMinorUnits()).toBe('150');
    expect(Money.of('7', 'BHD').toMinorUnits()).toBe('7000');
    expect(Money.of('19.99', 'EUR').multiply('3').toMinorUnits()).toBe('5997');
  });

  it('rejects fractional minor units instead of rounding them', () => {
    for (const minor of ['1.5', '0.1', '-2.25', '1.0', '0.0']) {
      expect(reasonOf(() => Money.fromMinorUnits(minor, 'EUR'))).toBe('fractional_minor_units');
    }
  });

  it('rejects an amount finer than the minor unit instead of rounding it', () => {
    expect(reasonOf(() => Money.of('1.005', 'EUR').toMinorUnits())).toBe('fractional_minor_units');
    expect(reasonOf(() => Money.of('0.5', 'JPY').toMinorUnits())).toBe('fractional_minor_units');
    expect(reasonOf(() => Money.of('0.00001', 'CLF').toMinorUnits())).toBe(
      'fractional_minor_units',
    );
    const vat = Money.of('19.99', 'EUR').multiply('0.07');
    expect(reasonOf(() => vat.toMinorUnits())).toBe('fractional_minor_units');
    expect(vat.round({ rounding: 'half-even' }).toMinorUnits()).toBe('140');
  });

  it('rejects anything that is not an integer string, a number above all', () => {
    for (const minor of ['', ' 1', '1e3', '+1', '01', '1,000', 'NaN', 'Infinity']) {
      expect(reasonOf(() => Money.fromMinorUnits(minor, 'EUR'))).toBe('invalid_decimal');
    }
    for (const minor of [150, 150n, null, undefined]) {
      expect(reasonOf(() => Money.fromMinorUnits(minor as never, 'EUR'))).toBe('invalid_decimal');
    }
  });

  it.each(['eur', 'XAU', 'BGN', '', 'EURO'])('rejects the code %j', (currency) => {
    expect(reasonOf(() => Money.fromMinorUnits('100', currency))).toBe('unknown_currency');
    expect(reasonOf(() => Money.fromMinorUnits('1.5', currency))).toBe('unknown_currency');
  });

  it('throws out_of_range rather than minor units of "Infinity"', () => {
    const edge = Money.of(`9${'0'.repeat(1_000_000)}`, 'EUR');
    expect(reasonOf(() => edge.toMinorUnits())).toBe('out_of_range');
  });
});
