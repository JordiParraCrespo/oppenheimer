/**
 * Which constraint a refused write broke, read from either shape the error
 * comes in. A regression answers "name taken" for a broken constraint that is
 * not the name's, or lets a taken name out as a 500.
 */
import { QueryFailedError } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { foreignKeyViolationOf, uniqueViolationOf } from '../constraint-violation';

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
