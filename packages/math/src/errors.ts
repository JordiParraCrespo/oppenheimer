export type MathErrorReason =
  | 'invalid_decimal'
  | 'invalid_scale'
  | 'invalid_rounding'
  | 'division_by_zero'
  | 'unknown_currency'
  | 'currency_mismatch'
  | 'fractional_minor_units'
  | 'out_of_range';

/** Every rejection this package makes. `reason` is stable; the message is for a log. */
export class MathError extends Error {
  readonly reason: MathErrorReason;

  constructor(reason: MathErrorReason, message: string) {
    super(message);
    this.name = 'MathError';
    this.reason = reason;
  }
}
