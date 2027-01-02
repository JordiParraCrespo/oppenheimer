/**
 * Which constraint a refused write broke, read from either shape the error
 * comes in. A regression answers "name taken" for a broken constraint that is
 * not the name's, or lets a taken name out as a 500.
 */
import { QueryFailedError } from 'typeorm';
import { describe, expect, it } from 'vitest';
import {
  foreignKeyViolationOf,
  isRefusedStatement,
  uniqueViolationOf,
} from '../constraint-violation';

const refused = (fields: Record<string, unknown>) =>
  Object.assign(new Error('duplicate key value violates unique constraint'), fields);

describe('uniqueViolationOf', () => {
  const taken = { code: '23505', constraint: 'UQ_user_username' };

  it('names the constraint on the driver error', () => {
    expect(uniqueViolationOf(refused(taken))).toBe('UQ_user_username');
  });

  it('names it through the QueryFailedError TypeORM wraps the driver error in', () => {
    const wrapped = new QueryFailedError('INSERT', [], refused(taken));

    expect(uniqueViolationOf(wrapped)).toBe('UQ_user_username');
    expect(uniqueViolationOf({ driverError: refused(taken) })).toBe('UQ_user_username');
  });

  it('is null for a write that failed for another reason', () => {
    expect(uniqueViolationOf(refused({ code: '23503', constraint: 'FK_bot_group' }))).toBeNull();
    expect(uniqueViolationOf(refused({ code: '23505' }))).toBeNull();
    expect(uniqueViolationOf(new Error('connection reset'))).toBeNull();
  });

  it.each([null, undefined, 'a string', 42])('is null for %s thrown', (thrown) => {
    expect(uniqueViolationOf(thrown)).toBeNull();
  });
});

describe('foreignKeyViolationOf', () => {
  it('names a broken foreign key, and no unique one', () => {
    expect(foreignKeyViolationOf(refused({ code: '23503', constraint: 'FK_bot_group' }))).toBe(
      'FK_bot_group',
    );
    expect(foreignKeyViolationOf(refused({ code: '23505', constraint: 'UQ_bot' }))).toBeNull();
  });
});

// A regression gives a write up while the database restarts, or sends it a value
// that it refuses over and over.
describe('isRefusedStatement', () => {
  it.each(['22021', '23503', '23514', '42703'])('is a statement refused with %s', (code) => {
    expect(isRefusedStatement(refused({ code }))).toBe(true);
    expect(isRefusedStatement(new QueryFailedError('UPDATE', [], refused({ code })))).toBe(true);
  });

  it.each(['ECONNREFUSED', '08006', '57P01', '57P03', '53300', '40P01', '40001'])(
    'is not a try that %s ended',
    (code) => {
      expect(isRefusedStatement(refused({ code }))).toBe(false);
    },
  );

  it.each([null, 'a string', new Error('Connection terminated unexpectedly')])(
    'is not %s',
    (thrown) => {
      expect(isRefusedStatement(thrown)).toBe(false);
    },
  );
});
