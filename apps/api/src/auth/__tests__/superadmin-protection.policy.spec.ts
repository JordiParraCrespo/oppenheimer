import { describe, expect, it } from 'vitest';
import { mayChangeAccount } from '../domain/superadmin-protection.policy';

describe('mayChangeAccount', () => {
  const admin = { id: 'a', role: 'admin' };
  const superadmin = { id: 's', role: 'user, superadmin' };
  const breakGlass = { id: 'AB-1', role: 'user' };
  const ids = ['ab-1'];

  it('keeps a superadmin’s account, by role or by break-glass id, from an admin', () => {
    expect(mayChangeAccount(admin, superadmin, ids)).toBe(false);
    expect(mayChangeAccount(admin, breakGlass, ids)).toBe(false);
  });

  it('lets superadmins of either kind change each other, and an admin anyone else', () => {
    expect(mayChangeAccount(superadmin, breakGlass, ids)).toBe(true);
    expect(mayChangeAccount(breakGlass, superadmin, ids)).toBe(true);
    expect(mayChangeAccount(admin, { id: 'x', role: null }, ids)).toBe(true);
    expect(mayChangeAccount(admin, { id: 'y', role: 'admin' }, ids)).toBe(true);
  });
});
