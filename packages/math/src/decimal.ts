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
  return representable(new Decimal(value), !/[1-9]/.test(value));
}

/**
 * Every value this package computes passes here: BigNumber turns a magnitude
 * past its range into `Infinity`, or below it into `0`, without saying so.
 * `mayBeZero` is whether a zero result is the true answer (operands that
 * cancel, a zero factor, a rounding the caller asked for).
 */
function representable(result: Decimal, mayBeZero: boolean): Decimal {
  if (!result.isFinite() || (result.isZero() && !mayBeZero)) {
    throw new MathError(
      'out_of_range',
      `Outside 10^-${MAX_EXPONENT} ≤ |x| < 10^${MAX_EXPONENT + 1}`,
    );
  }
  return result;
}

/** Fixed notation, no exponent, no trailing fraction zeros, and never `-0`. */
export function fromDecimal(value: Decimal, minScale = 0): string {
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

/** Subtract by negating `b`. */
export function addDecimal(a: Decimal, b: Decimal): Decimal {
  return representable(a.plus(b), a.isEqualTo(b.negated()));
}

export function multiplyDecimal(a: Decimal, b: Decimal): Decimal {
  return representable(a.times(b), a.isZero() || b.isZero());
}

export function roundDecimal(value: Decimal, options: RoundingOptions): Decimal {
  assertRounding(options);
  return representable(value.decimalPlaces(options.scale, ROUNDING_MODES[options.rounding]), true);
}

/** `comparedTo` answers `null` only for `NaN`, which `representable` never lets through. */
export function compareDecimal(a: Decimal, b: Decimal): -1 | 0 | 1 {
  return a.comparedTo(b) as -1 | 0 | 1;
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
  return representable(new Rounded(dividend).div(new Rounded(divisor)), true);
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

/** How much of a refused value an error quotes: enough to know it by, whatever was passed. */
export const QUOTED_VALUE_MAX_CHARS = 64;

function describe(value: unknown): string {
  if (typeof value === 'string') {
    return JSON.stringify(
      value.length > QUOTED_VALUE_MAX_CHARS ? `${value.slice(0, QUOTED_VALUE_MAX_CHARS)}…` : value,
    );
  }
  return typeof value === 'number' ? String(value) : typeof value;
}
