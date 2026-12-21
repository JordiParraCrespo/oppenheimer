import BigNumber from 'bignumber.js';
import { MathError } from './errors';

/**
 * The largest power of ten a value or a result may reach, either way: far past
 * any amount, and small enough that crossing it is a refusal, not a slow path.
 */
const MAX_EXPONENT = 1_000_000;

/**
 * Our own constructor, so no other caller of `BigNumber.config` can change how
 * this package rounds or prints. Division and rounding pass their mode and
 * scale on every call; nothing here relies on a default.
 */
const Decimal = BigNumber.clone({
  DECIMAL_PLACES: 0,
  ROUNDING_MODE: BigNumber.ROUND_DOWN,
  EXPONENTIAL_AT: [-1e9, 1e9],
  RANGE: [-MAX_EXPONENT, MAX_EXPONENT],
  POW_PRECISION: 0,
  MODULO_MODE: BigNumber.ROUND_DOWN,
  CRYPTO: false,
});
type Decimal = BigNumber;

const ROUNDING_MODES = {
  up: BigNumber.ROUND_UP,
  down: BigNumber.ROUND_DOWN,
  ceil: BigNumber.ROUND_CEIL,
  floor: BigNumber.ROUND_FLOOR,
  'half-up': BigNumber.ROUND_HALF_UP,
  'half-down': BigNumber.ROUND_HALF_DOWN,
  'half-even': BigNumber.ROUND_HALF_EVEN,
} as const;

/**
 * `up` and `down` are away from and towards zero; `ceil` and `floor` towards
 * positive and negative infinity; the `half-*` modes break a tie that way.
 */
export type RoundingMode = keyof typeof ROUNDING_MODES;

export const ROUNDING_MODE_NAMES = Object.keys(ROUNDING_MODES) as readonly RoundingMode[];

/** The most digits after the point a division or a rounding may ask for. */
export const MAX_SCALE = 1000;

export interface RoundingOptions {
  /** Digits kept after the point, an integer from 0 to `MAX_SCALE`. */
  scale: number;
  rounding: RoundingMode;
}

/**
 * A plain decimal: an optional minus, an integer part with no leading zero,
 * and an optional fraction with at least one digit. No plus sign, exponent,
 * spaces, separators, `NaN` or `Infinity`.
 */
const DECIMAL_PATTERN = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;

export function isDecimal(value: unknown): value is string {
  return typeof value === 'string' && DECIMAL_PATTERN.test(value);
}

export function toDecimal(value: unknown): Decimal {
  if (!isDecimal(value)) {
    throw new MathError('invalid_decimal', `Not a decimal string: ${describe(value)}`);
  }
  const decimal = new Decimal(value);
  if (!decimal.isFinite() || (decimal.isZero() && /[1-9]/.test(value))) {
    throw new MathError(
      'out_of_range',
      `Outside 10^-${MAX_EXPONENT} ≤ |x| < 10^${MAX_EXPONENT + 1}: ${describe(value)}`,
    );
  }
  return decimal;
}

/** Fixed notation, no exponent, no trailing fraction zeros, and never `-0`. */
export function fromDecimal(value: Decimal, minScale = 0): string {
  if (!value.isFinite()) {
    throw new MathError('out_of_range', 'The result is too large to represent');
  }
  const scale = Math.max(minScale, value.decimalPlaces() ?? 0);
  return (value.isZero() ? value.abs() : value).toFixed(scale);
}

export function assertRounding(options: RoundingOptions): void {
  const { scale, rounding } = options ?? ({} as Partial<RoundingOptions>);
  if (!Number.isInteger(scale) || scale < 0 || scale > MAX_SCALE) {
    throw new MathError(
      'invalid_scale',
      `Scale must be an integer from 0 to ${MAX_SCALE}: ${describe(scale)}`,
    );
  }
  if (typeof rounding !== 'string' || !Object.hasOwn(ROUNDING_MODES, rounding)) {
    throw new MathError(
      'invalid_rounding',
      `Rounding must be one of ${ROUNDING_MODE_NAMES.join(', ')}: ${describe(rounding)}`,
    );
  }
}

/** `a + b`, refusing a nonzero sum BigNumber would round to zero. Subtract by negating `b`. */
export function addDecimal(a: Decimal, b: Decimal): Decimal {
  const sum = a.plus(b);
  if (sum.isZero() && !a.isEqualTo(b.negated())) {
    throw new MathError('out_of_range', `The sum is smaller than 10^-${MAX_EXPONENT}`);
  }
  return sum;
}

export function multiplyDecimal(a: Decimal, b: Decimal): Decimal {
  const product = a.times(b);
  if (product.isZero() && !a.isZero() && !b.isZero()) {
    throw new MathError('out_of_range', `The product is smaller than 10^-${MAX_EXPONENT}`);
  }
  return product;
}

export function roundDecimal(value: Decimal, options: RoundingOptions): Decimal {
  assertRounding(options);
  return value.decimalPlaces(options.scale, ROUNDING_MODES[options.rounding]);
}

export function divideDecimal(
  dividend: Decimal,
  divisor: Decimal,
  options: RoundingOptions,
): Decimal {
  assertRounding(options);
  if (divisor.isZero()) {
    throw new MathError('division_by_zero', 'Cannot divide by zero');
  }
  const Rounded = dividerFor(options);
  return new Rounded(dividend).div(new Rounded(divisor));
}

/** At most `(MAX_SCALE + 1) × 7` constructors, one per scale and mode asked for. */
const dividers = new Map<string, typeof Decimal>();

function dividerFor({ scale, rounding }: RoundingOptions): typeof Decimal {
  const key = `${scale}:${rounding}`;
  let divider = dividers.get(key);
  if (!divider) {
    divider = Decimal.clone({
      DECIMAL_PLACES: scale,
      ROUNDING_MODE: ROUNDING_MODES[rounding],
      RANGE: [-MAX_EXPONENT, MAX_EXPONENT],
    });
    dividers.set(key, divider);
  }
  return divider;
}

function describe(value: unknown): string {
  if (typeof value === 'string') {
    return JSON.stringify(value.length > 64 ? `${value.slice(0, 64)}…` : value);
  }
  return typeof value === 'number' ? String(value) : typeof value;
}
