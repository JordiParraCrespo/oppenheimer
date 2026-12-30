import { describe, expect, it } from 'vitest';
import { AppError } from '../app.error';
import { namedCatalogErrors } from '../named-catalog-errors';

/**
 * A module learns some of its failures while running, from a policy or an upstream
 * status. The error it raises then must be the same named class a direct `throw` uses,
 * or `instanceof` and the log's name depend on which path failed.
 */

const ThingErrors = {
  NOT_FOUND: { code: 'THING_001', message: 'Thing not found', httpStatus: 404 },
  BUSY: { code: 'THING_002', message: 'Thing is busy', httpStatus: 409 },
} as const;

const OTHER = { code: 'OTHER_001', message: 'Something else', httpStatus: 400 };

describe('namedCatalogErrors', () => {
  const { classes, raise } = namedCatalogErrors('Thing', ThingErrors);

  it('names a class for every entry of the catalog', () => {
    expect(Object.values(classes).map((Named) => Named.name)).toEqual([
      'ThingNotFoundError',
      'ThingBusyError',
    ]);
  });

  it('raises an entry chosen at run time as its own class, with everything it was given', () => {
    const cause = new Error('underneath');
    const error = raise(ThingErrors.BUSY, {
      detail: 'in use',
      extensions: { by: 'a' },
      cause,
      retryAfterSeconds: 5,
    });

    expect(error).toBeInstanceOf(classes.BUSY);
    expect(error).toMatchObject({
      name: 'ThingBusyError',
      code: 'THING_002',
      detail: 'in use',
      extensions: { by: 'a' },
      retryAfterSeconds: 5,
    });
    expect(error.cause).toBe(cause);
    expect(error.getStatus()).toBe(409);
  });

  it('raises an entry of another catalog as a plain AppError of that entry', () => {
    const error = raise(OTHER);

    expect(error.constructor).toBe(AppError);
    expect(error).toMatchObject({ code: 'OTHER_001' });
  });
});
