import { AppError } from '@oppenheimer/backend-core';
import { APIError } from 'better-auth/api';
import { describe, expect, it } from 'vitest';
import {
  asArray,
  asRecord,
  type BetterAuthFailure,
  betterAuthFields,
  betterAuthInvoker,
  isoTimeOf,
  unwrap,
  unwrapArray,
} from '../infrastructure/better-auth.util';

describe('asRecord', () => {
  it('returns the object itself when given a plain object', () => {
    const obj = { a: 1 };
    expect(asRecord(obj)).toBe(obj);
  });

  it('returns an empty object for non-objects and null', () => {
    expect(asRecord(null)).toEqual({});
    expect(asRecord(undefined)).toEqual({});
    expect(asRecord('string')).toEqual({});
    expect(asRecord(42)).toEqual({});
  });

  it('treats an array as an object (typeof array === object)', () => {
    const arr = [1, 2];
    expect(asRecord(arr)).toBe(arr);
  });
});

describe('asArray', () => {
  it('returns arrays untouched', () => {
    const arr = [1, 2, 3];
    expect(asArray(arr)).toBe(arr);
  });

  it('returns an empty array for non-arrays', () => {
    expect(asArray(null)).toEqual([]);
    expect(asArray({})).toEqual([]);
    expect(asArray('nope')).toEqual([]);
  });
});

describe('unwrap', () => {
  it('unwraps a single-key envelope', () => {
    expect(unwrap({ member: { id: '1' } }, 'member')).toEqual({ id: '1' });
  });

  it('returns the value itself when the key is absent', () => {
    const value = { id: '1' };
    expect(unwrap(value, 'member')).toBe(value);
  });

  it('returns the envelope value even when it is null/undefined', () => {
    expect(unwrap({ member: null }, 'member')).toBeNull();
  });
});

describe('unwrapArray', () => {
  it('unwraps an array envelope', () => {
    expect(unwrapArray({ members: [{ id: '1' }] }, 'members')).toEqual([{ id: '1' }]);
  });

  it('coerces to an array when the key is absent', () => {
    expect(unwrapArray([{ id: '1' }], 'members')).toEqual([{ id: '1' }]);
    expect(unwrapArray('nope', 'members')).toEqual([]);
  });

  it('returns an empty array when the enveloped value is not an array', () => {
    expect(unwrapArray({ members: 'nope' }, 'members')).toEqual([]);
  });
});

describe('betterAuthInvoker', () => {
  const CATALOG = {
    NOT_FOUND: { code: 'ORG_001', message: 'Organization not found', httpStatus: 404 },
    SLUG_TAKEN: {
      code: 'ORG_002',
      message: 'That organization slug is already taken',
      httpStatus: 409,
    },
    UPSTREAM_FAILED: {
      code: 'ORG_016',
      message: 'The organization service failed to handle this request',
      httpStatus: 502,
    },
  } as const;

  const mapper = ({ upstreamCode, status }: BetterAuthFailure) => {
    if (upstreamCode === 'ORGANIZATION_SLUG_ALREADY_TAKEN') return CATALOG.SLUG_TAKEN;
    if (status >= 500) return CATALOG.UPSTREAM_FAILED;
    return CATALOG.NOT_FOUND;
  };

  const invoke = betterAuthInvoker(
    mapper,
    (definition, options) => new AppError(definition, options),
  );

  it('returns the value from a successful call', async () => {
    await expect(invoke(() => Promise.resolve('ok'))).resolves.toBe('ok');
  });

  it('turns an APIError into a catalog AppError, keeping the upstream code and message', async () => {
    const apiError = new APIError('CONFLICT', {
      message: 'Organization slug already taken',
      code: 'ORGANIZATION_SLUG_ALREADY_TAKEN',
    });

    const err = await invoke(() => Promise.reject(apiError)).catch((e: AppError) => e);

    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('ORG_002');
    expect(err.title).toBe('That organization slug is already taken');
    expect(err.getStatus()).toBe(409);
    expect(err.detail).toBeUndefined();
    expect(err.upstreamMessage).toBe('Organization slug already taken');
    expect(err.extensions).toEqual({ upstreamCode: 'ORGANIZATION_SLUG_ALREADY_TAKEN' });
  });

  it('passes the status to the mapper when the APIError carries no code', async () => {
    const err = await invoke(() => Promise.reject(new APIError('BAD_REQUEST', {}))).catch(
      (e: AppError) => e,
    );

    expect(err.code).toBe('ORG_001');
    expect(err.extensions).toEqual({});
  });

  const hangUp = new Error('socket hang up');

  // AppError keeps only an `Error` as its cause.
  it.each([
    ['a non-APIError', hangUp, hangUp],
    ['a thrown non-Error value', 'string failure', undefined],
  ])('maps %s onto the catalog as an upstream failure', async (_label, thrown, cause) => {
    const err = await invoke(() => Promise.reject(thrown)).catch((e: AppError) => e);

    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('ORG_016');
    expect(err.getStatus()).toBe(502);
    // The underlying message is for the log only — never the response.
    expect(err.detail).toBeUndefined();
    expect(err.cause).toBe(cause);
  });
});

describe('isoTimeOf', () => {
  // An OAuth grant created later in the same second as a password reset must
  // not read as issued before the reset's cutoff.
  it('keeps a Date to the millisecond, so a cutoff in the same second compares right', () => {
    const issued = new Date('2026-11-27T20:00:00.750Z');
    expect(isoTimeOf(issued)).toBe('2026-11-27T20:00:00.750Z');
    expect(Date.parse(isoTimeOf(issued))).toBeGreaterThan(Date.parse('2026-11-27T20:00:00.250Z'));
  });

  it('keeps an ISO string as given and reads anything else as an unknown time', () => {
    expect(isoTimeOf('2026-11-27T20:00:00.750Z')).toBe('2026-11-27T20:00:00.750Z');
    expect(isoTimeOf(undefined)).toBe('');
    expect(isoTimeOf(1_795_000_000_000)).toBe('');
    expect(isoTimeOf(new Date(Number.NaN))).toBe('');
  });
});

describe('betterAuthFields', () => {
  class Refused extends Error {}
  const fields = betterAuthFields((cause) => new Refused('refused', { cause }));

  it.each([
    ['a missing', undefined],
    ['a null', null],
    ['an empty', ''],
    ['a blank', '  '],
    ['a boolean', false],
    ['an object', {}],
    ['a NaN', Number.NaN],
  ])('refuses %s id', (_, id) => {
    expect(() => fields.id({ id }, 'id')).toThrow(Refused);
  });

  it('reads an id as given, a numeric one as text', () => {
    expect(fields.id({ id: 'u1' }, 'id')).toBe('u1');
    expect(fields.id({ id: 0 }, 'id')).toBe('0');
  });

  // `new Date` makes a date of most of these: null is 1970, `true` a
  // millisecond later, "1" is 2001 and February 30th is March 1st.
  it.each([
    [undefined],
    [null],
    [true],
    [1_795_000_000_000],
    [''],
    ['1'],
    ['yesterday'],
    ['2024-02-30T00:00:00.000Z'],
    ['2024-01-01T00:00:00+99:99'],
    [new Date(Number.NaN)],
  ])('refuses %s as a date', (at) => {
    expect(() => fields.date({ at }, 'at')).toThrow(Refused);
  });

  it.each([
    [new Date('2024-01-01T00:00:00.250Z')],
    ['2024-01-01T00:00:00.250Z'],
    ['2024-01-01T02:00:00.250+02:00'],
  ])('reads %s as that instant', (at) => {
    expect(fields.date({ at }, 'at').toISOString()).toBe('2024-01-01T00:00:00.250Z');
  });

  it('answers null for an absent nullable field and refuses a malformed one', () => {
    expect(fields.idOrNull({}, 'teamId')).toBeNull();
    expect(fields.dateOrNull({ updatedAt: null }, 'updatedAt')).toBeNull();
    expect(() => fields.idOrNull({ teamId: '' }, 'teamId')).toThrow(Refused);
    expect(() => fields.dateOrNull({ updatedAt: '' }, 'updatedAt')).toThrow(Refused);
  });

  it('names the field in the cause, and never quotes the value', () => {
    const read = () => fields.text({ email: ['a@b.com'] }, 'email');
    expect(read).toThrow(
      expect.objectContaining({
        cause: expect.objectContaining({ message: 'Better Auth answered no usable "email"' }),
      }),
    );
  });
});
