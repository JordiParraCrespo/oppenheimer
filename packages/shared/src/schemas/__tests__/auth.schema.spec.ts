import { describe, expect, it } from 'vitest';
import { newPasswordSchema } from '../auth.schema.js';

describe('newPasswordSchema', () => {
  const schema = newPasswordSchema('No coinciden');
  const password = 'correct horse battery';

  it('takes a password typed the same twice', () => {
    expect(schema.safeParse({ password, confirmPassword: password }).success).toBe(true);
  });

  it('says on the second field, in the words it was given, that the two differ', () => {
    const { error } = schema.safeParse({ password, confirmPassword: `${password}s` });
    expect(error?.issues).toMatchObject([{ path: ['confirmPassword'], message: 'No coinciden' }]);
  });
});
