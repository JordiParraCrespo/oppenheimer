import { describe, expect, it } from 'vitest';
import { compareCosts, shareCost, sumCosts } from '../domain/usage/session-cost.policy';

/**
 * How `v1` sums and orders costs that are decimal strings inside the API.
 * What breaks it: parts summed as floats, or a sum on the exact decimals where
 * the numbers of `v1` have always answered another cent.
 */
describe('sumCosts', () => {
  it('sums to the last digit, and nothing to 0', () => {
    expect(sumCosts(Array.from({ length: 10 }, () => '0.1'))).toBe('1');
    expect(sumCosts(['0.000000001', '99999.999999999'])).toBe('100000');
    expect(sumCosts([])).toBe('0');
  });

  // The largest figure of 15 digits at nine decimals comes back as it is.
  it('leaves up to 15 digits alone', () => {
    expect(sumCosts(['999999.999999999'])).toBe('999999.999999999');
  });

  // Exactly 26305960.765, a cent more once rounded.
  it('reads parts past what a double holds through the double', () => {
    expect(sumCosts(['19900129.306541355', '6405831.458458645'])).toBe('26305960.764999997');
  });
});

describe('shareCost', () => {
  // Divided as floats, $0.105 over three is 0.034999999999999996.
  it('divides on the decimal, a half cent staying one', () => {
    expect(shareCost('0.105', 3)).toBe('0.035');
    expect(shareCost('0', 3)).toBe('0');
  });
});

describe('compareCosts', () => {
  it('orders by value, not by text', () => {
    expect(['10', '9', '0.00000033', '0'].sort(compareCosts)).toEqual([
      '0',
      '0.00000033',
      '9',
      '10',
    ]);
  });

  it('ties two costs that are one number', () => {
    expect(compareCosts('90071992.54740984', '90071992.54740985')).toBe(0);
  });
});
