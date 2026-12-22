import { namedErrorClass } from '@oppenheimer/backend-core';
import { ThrottlingErrors } from '../domain/throttling.errors';

const throttlingErrorClass = (key: keyof typeof ThrottlingErrors) =>
  namedErrorClass('Throttling', key, ThrottlingErrors[key]);

/**
 * The named classes of the `ThrottlingErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const ThrottlingTooManyRequestsError = throttlingErrorClass('TOO_MANY_REQUESTS');
