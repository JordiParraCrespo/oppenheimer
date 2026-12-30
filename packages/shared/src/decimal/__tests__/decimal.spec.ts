import { describe, expect, it } from 'vitest';
import { decimalOf, divideExact, roundHalfUp, sumExact, toFixedExact } from '../index';

describe('decimalOf', () => {
  // Regression: `String(1e-7)` is `1e-7`, which SafeMath refuses, so a tiny
  // cost would have thrown instead of being summed.
  it.each([
    [0, '0'],
    [-0, '0'],
    [0.1, '0.1'],
    [-12.5, '-12.5'],
    [1e-7, '0.0000001'],
    [-2.5e-9, '-0.0000000025'],
    [5e-324, `0.${'0'.repeat(323)}5`],
    [2 ** 53, '9007199254740992'],
    [1.5e21, '1500000000000000000000'],
  ])('writes %s as a plain decimal', (value, decimal) => {
    expect(decimalOf(value)).toBe(decimal);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])('refuses %s', (value) => {
    expect(() => decimalOf(value)).toThrow(RangeError);
  });
});

describe('sumExact', () => {
  // Regression: added as floats, ten dimes are 0.9999999999999999.
  it('adds decimals with no drift, whatever their sign, size or order', () => {
    expect(sumExact(Array.from({ length: 10 }, () => 0.1))).toBe(1);
    expect(sumExact([0.1, 0.2, -0.3])).toBe(0);
    expect(sumExact([1e-9, 123_456.789])).toBe(123_456.789000001);
    expect(sumExact([])).toBe(0);
  });
});

describe('divideExact', () => {
  // Regression: 0.105 / 3 as floats is 0.034999999999999996, a cent short once rounded.
  it('divides as decimals, so a half cent stays one', () => {
    expect(divideExact(0.105, 3)).toBe(0.035);
    expect(roundHalfUp(divideExact(0.105, 3), 2)).toBe(0.04);
    expect(divideExact(-1, 3)).toBe(-0.3333333333333333);
  });

  it('refuses a zero divisor rather than answering Infinity', () => {
    expect(() => divideExact(1, 0)).toThrow(
      expect.objectContaining({ reason: 'division_by_zero' }),
    );
  });
});

describe('roundHalfUp', () => {
  // Regression: a decimal tie whose double sits a hair under it rounded down.
  it.each([
    [1.005, 1.01],
    [0.285, 0.29],
    [8.575, 8.58],
    [1.0049999, 1],
    [1e-9, 0],
  ])('rounds the decimal %s to %s cents', (value, cents) => {
    expect(roundHalfUp(value, 2)).toBe(cents);
  });

  // The policy the mappers had: `Math.round` sends a negative tie up, towards zero.
  it.each([-2.5, -1.25, -0.5, 0.5, 2.5, 3.75, -3.7, 12])(
    'breaks a tie at %s as Math.round does',
    (value) => {
      expect(roundHalfUp(value, 0)).toBe(Math.round(value) + 0);
    },
  );

  it('answers what Math.round did for every tenth of a cent that is no tie', () => {
    for (let mills = -5_000; mills <= 5_000; mills++) {
      if (Math.abs(mills) % 10 === 5) continue;
      const value = mills / 1000;
      expect(roundHalfUp(value, 2)).toBe(Math.round(value * 100) / 100 + 0);
    }
  });
});

describe('toFixedExact', () => {
  // `numeric(12,6)` takes the digits as written. Regression: `(5e-7).toFixed(6)`
  // is `0.000000`, half a millionth lost to the double below it.
  it('keeps trailing zeros and rounds the decimal, a tie away from zero', () => {
    expect(toFixedExact(0.42, 6)).toBe('0.420000');
    expect(toFixedExact(5e-7, 6)).toBe('0.000001');
    expect(toFixedExact(-1.005, 2)).toBe('-1.01');
    expect(toFixedExact(1234, 0)).toBe('1234');
  });
});
