/** What a time primitive throws. `code` and `httpStatus` are the ones the API answers a refused argument with. */
export class TimeArgumentError extends Error {
  readonly httpStatus = 400;

  constructor(
    readonly code: 'GENERIC.ARGUMENT_INVALID' | 'GENERIC.ARGUMENT_OUT_OF_RANGE',
    message: string,
  ) {
    super(message);
    this.name = 'TimeArgumentError';
  }
}

export interface TimeErrorFactory {
  /** The value is not one the primitive can hold: `NaN`, a string, half a millisecond. */
  invalid(message: string): Error;
  /** The value is a number of the right kind, past the range. */
  outOfRange(message: string): Error;
}

let factory: TimeErrorFactory = {
  invalid: (message) => new TimeArgumentError('GENERIC.ARGUMENT_INVALID', message),
  outOfRange: (message) => new TimeArgumentError('GENERIC.ARGUMENT_OUT_OF_RANGE', message),
};

/**
 * Has the primitives throw a host's own exceptions. This package may not load
 * the backend's exception classes, and the API recognises a refused argument
 * by class; `@oppenheimer/backend-core` calls this once, as it loads.
 */
export function throwTimeErrorsAs(next: TimeErrorFactory): void {
  factory = next;
}

export function invalidTime(message: string): Error {
  return factory.invalid(message);
}

export function timeOutOfRange(message: string): Error {
  return factory.outOfRange(message);
}
