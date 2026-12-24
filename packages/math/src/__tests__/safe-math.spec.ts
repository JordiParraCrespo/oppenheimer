import BigNumber from 'bignumber.js';
import { afterEach, describe, expect, it } from 'vitest';
import { MathError, type MathErrorReason, SafeMath } from '../index';

function reasonOf(run: () => unknown): MathErrorReason | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof MathError) return error.reason;
    throw error;
  }
  return undefined;
}

const HUGE = `9${'9'.repeat(59)}.${'9'.repeat(40)}`;
const TINY = `0.${'0'.repeat(79)}1`;

describe('SafeMath accepts only plain decimal strings', () => {
  it.each([
    '0',
    '-0',
    '7',
    '-7',
    '0.5',
    '-0.000001',
    '1.50',
    '123456789012345678901234567890',
    HUGE,
    TINY,
  ])('accepts %s', (value) => {
    expect(SafeMath.isDecimal(value)).toBe(true);
  });

  it.each([
    '',
    ' 1',
    '1 ',
    '+1',
    '--1',
    '01',
    '-01.5',
    '.5',
    '5.',
    '1e3',
    '1E-3',
    '1,000',
    '1_000',
    '0x10',
    'NaN',
    'Infinity',
    '-Infinity',
    '١٢',
    '1.2.3',
  ])('rejects %j', (value) => {
    expect(SafeMath.isDecimal(value)).toBe(false);
    expect(reasonOf(() => SafeMath.add(value, '1'))).toBe('invalid_decimal');
    expect(reasonOf(() => SafeMath.multiply('1', value))).toBe('invalid_decimal');
  });

  it.each([1, 0.1, Number.NaN, null, undefined, 10n, {}])(
    'rejects a non-string %s rather than coercing it',
    (value) => {
      expect(reasonOf(() => SafeMath.add(value as never, '1'))).toBe('invalid_decimal');
    },
  );
});

describe('SafeMath refuses a value outside 10^-1000000 ≤ |x| < 10^1000001', () => {
  it('rejects an input it would round to Infinity or to zero', () => {
    expect(SafeMath.isDecimal(`1${'0'.repeat(1_000_000)}`)).toBe(true);
    expect(reasonOf(() => SafeMath.normalize(`1${'0'.repeat(1_000_001)}`))).toBe('out_of_range');
    expect(reasonOf(() => SafeMath.normalize(`0.${'0'.repeat(1_000_000)}1`))).toBe('out_of_range');
    expect(
      reasonOf(() => SafeMath.multiply(`1${'0'.repeat(600_000)}`, `1${'0'.repeat(600_000)}`)),
    ).toBe('out_of_range');
    const tiny = `0.${'0'.repeat(600_000)}1`;
    expect(reasonOf(() => SafeMath.multiply(tiny, tiny))).toBe('out_of_range');
  });

  it('rejects a difference smaller than 10^-1000000 rather than a silent zero', () => {
    const edge = `0.${'0'.repeat(999_999)}1`;
    const near = `${edge}1`;
    expect(reasonOf(() => SafeMath.subtract(near, edge))).toBe('out_of_range');
    expect(reasonOf(() => SafeMath.add(near, `-${edge}`))).toBe('out_of_range');
    expect(SafeMath.subtract(edge, edge)).toBe('0');
    expect(SafeMath.add(edge, `-${edge}`)).toBe('0');
  });
});

describe('SafeMath emits canonical decimal strings', () => {
  it('drops trailing zeros and never writes -0 or an exponent', () => {
    expect(SafeMath.normalize('1.500')).toBe('1.5');
    expect(SafeMath.normalize('-0.000')).toBe('0');
    expect(SafeMath.subtract('0.1', '0.1')).toBe('0');
    expect(SafeMath.multiply('-0', '5')).toBe('0');
    expect(SafeMath.normalize(TINY)).toBe(TINY);
    expect(SafeMath.multiply('1000000000000000000000', '1000000000000000000000')).toBe(
      `1${'0'.repeat(42)}`,
    );
  });
});

describe('SafeMath keeps addition and multiplication exact', () => {
  it('adds the cases binary floating point gets wrong', () => {
    expect(SafeMath.add('0.1', '0.2')).toBe('0.3');
    expect(SafeMath.subtract('0.3', '0.1')).toBe('0.2');
    expect(SafeMath.multiply('1.1', '1.1')).toBe('1.21');
    expect(SafeMath.multiply('0.07', '19.99')).toBe('1.3993');
  });

  it('adds past the 2^53 limit of a number without losing a digit', () => {
    expect(SafeMath.add('9007199254740993', '1')).toBe('9007199254740994');
    expect(SafeMath.add(HUGE, TINY)).toBe(`${HUGE}${'0'.repeat(39)}1`);
    expect(SafeMath.subtract(SafeMath.add(HUGE, TINY), HUGE)).toBe(TINY);
  });

  it('multiplies huge by tiny and keeps every digit', () => {
    const product = SafeMath.multiply(HUGE, TINY);
    expect(SafeMath.isDecimal(product)).toBe(true);
    expect(SafeMath.divide(product, TINY, { scale: 40, rounding: 'down' })).toBe(HUGE);
    expect(SafeMath.multiply(TINY, TINY)).toBe(`0.${'0'.repeat(159)}1`);
  });

  it('carries signs through', () => {
    expect(SafeMath.add('-1.25', '0.25')).toBe('-1');
    expect(SafeMath.multiply('-0.5', '-0.5')).toBe('0.25');
    expect(SafeMath.multiply('-2', '0.5')).toBe('-1');
    expect(SafeMath.negate('3.5')).toBe('-3.5');
    expect(SafeMath.negate('0')).toBe('0');
    expect(SafeMath.abs('-3.5')).toBe('3.5');
  });
});

describe('SafeMath divides only with an explicit scale and rounding', () => {
  it('rounds the quotient to the scale asked for', () => {
    expect(SafeMath.divide('1', '3', { scale: 0, rounding: 'half-even' })).toBe('0');
    expect(SafeMath.divide('2', '3', { scale: 2, rounding: 'half-even' })).toBe('0.67');
    expect(SafeMath.divide('2', '3', { scale: 3, rounding: 'down' })).toBe('0.666');
    expect(SafeMath.divide('-2', '3', { scale: 3, rounding: 'floor' })).toBe('-0.667');
    expect(SafeMath.divide('1', '8', { scale: 30, rounding: 'half-up' })).toBe('0.125');
  });

  it('rejects a zero divisor, however it is written', () => {
    for (const zero of ['0', '-0', '0.000']) {
      expect(reasonOf(() => SafeMath.divide('1', zero, { scale: 2, rounding: 'half-up' }))).toBe(
        'division_by_zero',
      );
    }
  });

  it.each([
    [undefined, 'invalid_scale'],
    [{}, 'invalid_scale'],
    [{ rounding: 'half-up' }, 'invalid_scale'],
    [{ scale: -1, rounding: 'half-up' }, 'invalid_scale'],
    [{ scale: 1.5, rounding: 'half-up' }, 'invalid_scale'],
    [{ scale: 1001, rounding: 'half-up' }, 'invalid_scale'],
    [{ scale: Number.NaN, rounding: 'half-up' }, 'invalid_scale'],
    [{ scale: 2 }, 'invalid_rounding'],
    [{ scale: 2, rounding: 'HALF_UP' }, 'invalid_rounding'],
    [{ scale: 2, rounding: 'toString' }, 'invalid_rounding'],
  ])('rejects options %j', (options, reason) => {
    expect(reasonOf(() => SafeMath.divide('1', '3', options as never))).toBe(reason);
  });
});

describe('SafeMath rounds by the named mode', () => {
  const cases: Array<[string, string, string, string, string, string, string, string]> = [
    // value, up, down, ceil, floor, half-up, half-down, half-even
    ['2.5', '3', '2', '3', '2', '3', '2', '2'],
    ['3.5', '4', '3', '4', '3', '4', '3', '4'],
    ['-2.5', '-3', '-2', '-2', '-3', '-3', '-2', '-2'],
    ['2.51', '3', '2', '3', '2', '3', '3', '3'],
    ['-0.4', '-1', '0', '0', '-1', '0', '0', '0'],
  ];
  const modes = ['up', 'down', 'ceil', 'floor', 'half-up', 'half-down', 'half-even'] as const;

  it.each(cases)('rounds %s', (value, ...expected) => {
    modes.forEach((rounding, i) => {
      expect(SafeMath.round(value, { scale: 0, rounding })).toBe(expected[i]);
    });
  });

  it('pads to the scale with toFixed', () => {
    expect(SafeMath.toFixed('1.5', { scale: 2, rounding: 'half-even' })).toBe('1.50');
    expect(SafeMath.toFixed('1.005', { scale: 2, rounding: 'half-up' })).toBe('1.01');
    expect(SafeMath.toFixed('-0.001', { scale: 2, rounding: 'half-up' })).toBe('0.00');
    expect(SafeMath.toFixed('7', { scale: 3, rounding: 'down' })).toBe('7.000');
  });
});

describe('SafeMath compares values, not spellings', () => {
  it('orders and equates', () => {
    expect(SafeMath.compare('1.50', '1.5')).toBe(0);
    expect(SafeMath.compare('-1', '0')).toBe(-1);
    expect(SafeMath.compare(HUGE, '1')).toBe(1);
    expect(SafeMath.equals('-0', '0')).toBe(true);
    expect(SafeMath.isZero('0.000')).toBe(true);
    expect(SafeMath.isNegative('-0')).toBe(false);
    expect(SafeMath.isNegative('-0.01')).toBe(true);
  });
});

describe("SafeMath ignores the shared BigNumber's configuration", () => {
  const defaults = BigNumber.config({});

  afterEach(() => {
    BigNumber.config(defaults);
  });

  it('keeps its results when another caller reconfigures BigNumber', () => {
    BigNumber.config({
      DECIMAL_PLACES: 1,
      ROUNDING_MODE: BigNumber.ROUND_UP,
      EXPONENTIAL_AT: 1,
      RANGE: 5,
    });
    expect(SafeMath.divide('2', '3', { scale: 4, rounding: 'down' })).toBe('0.6666');
    expect(SafeMath.multiply('1000', '1000')).toBe('1000000');
    expect(SafeMath.add(TINY, '0')).toBe(TINY);
  });
});
