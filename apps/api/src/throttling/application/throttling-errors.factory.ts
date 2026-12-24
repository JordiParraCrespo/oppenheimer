import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { ThrottlingErrors } from '../domain/throttling.errors';

const { classes } = namedCatalogErrors('Throttling', ThrottlingErrors);

/**
 * The named classes of the `ThrottlingErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const ThrottlingTooManyRequestsError = classes.TOO_MANY_REQUESTS;
