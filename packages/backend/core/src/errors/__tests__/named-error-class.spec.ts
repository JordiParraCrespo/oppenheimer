import { HttpStatus } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AppError } from '../app.error';
import { namedErrorClass } from '../named-error-class';

/**
 * `namedErrorClass` gives a module's catalog entry a class of its own: an `AppError` of
 * that entry and nothing more, named after its key. The modules' own specs prove the
 * classes they export; this proves the naming and that the class adds nothing to the
 * error a plain `AppError` of the entry would be.
 */

const NOT_FOUND = {
  code: 'THING_001',
  message: 'Thing not found',
  httpStatus: HttpStatus.NOT_FOUND,
};

describe('namedErrorClass', () => {
  it('names the class and every error it builds after the prefix and the key', () => {
    const ThingNotFoundError = namedErrorClass('Thing', 'NOT_FOUND', NOT_FOUND);

    expect(ThingNotFoundError.name).toBe('ThingNotFoundError');
    expect(new ThingNotFoundError().name).toBe('ThingNotFoundError');
    expect(namedErrorClass('Thing', 'HAS_OPEN_2FA_SESSIONS', NOT_FOUND).name).toBe(
      'ThingHasOpen2faSessionsError',
    );
  });

  it('raises exactly its entry, with the detail, extensions, cause and retry it is given', () => {
    const ThingNotFoundError = namedErrorClass('Thing', 'NOT_FOUND', NOT_FOUND);
    const cause = new Error('underneath');
    const options = {
      detail: 'No thing with id t1',
      extensions: { thingId: 't1' },
      cause,
      retryAfterSeconds: 30,
    };

    const named = new ThingNotFoundError(options);
    const plain = new AppError(NOT_FOUND, options);

    expect(named).toBeInstanceOf(AppError);
    expect(named.getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect(named.cause).toBe(cause);
    expect(named.getResponse()).toEqual(plain.getResponse());
    for (const key of [
      'code',
      'title',
      'detail',
      'type',
      'extensions',
      'retryAfterSeconds',
    ] as const) {
      expect(named[key]).toEqual(plain[key]);
    }
  });

  it('builds a separate class each call, so one entry never catches another', () => {
    const A = namedErrorClass('Thing', 'NOT_FOUND', NOT_FOUND);
    const B = namedErrorClass('Thing', 'GONE', { ...NOT_FOUND, code: 'THING_002' });

    expect(new A()).not.toBeInstanceOf(B);
    expect(new B()).not.toBeInstanceOf(A);
  });

  // A key is code, not input, so a malformed one fails where the class is built
  // rather than naming the class `ThingundefinedError`.
  it.each(['', 'not_found', 'NOT__FOUND', '_NOT_FOUND', 'NOT_FOUND_', 'NOT-FOUND'])(
    'refuses the key %j, which is not SCREAMING_SNAKE_CASE',
    (key) => {
      expect(() => namedErrorClass('Thing', key, NOT_FOUND)).toThrow(/SCREAMING_SNAKE_CASE/);
    },
  );
});
