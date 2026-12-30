import { admin } from 'better-auth/plugins';
import { describe, expect, it } from 'vitest';

/**
 * `protectSuperadmins` finds whose account a call is about by `userId` or
 * `sessionToken` in its body. A Better Auth upgrade that adds an endpoint
 * naming the account any other way would pass unguarded, so it has to be read
 * and listed here first.
 */
describe('the admin plugin’s endpoints', () => {
  it('name the account in a way the superadmin guard sees, but for these', () => {
    const unseen = Object.entries(admin().endpoints)
      .filter(([, { options }]) => {
        const fields = (options as { body?: { shape?: object } }).body?.shape ?? {};
        return !('userId' in fields || 'sessionToken' in fields);
      })
      .map(([name]) => name);

    expect(unseen.sort()).toEqual([
      // Makes an account; `set-role` decides whether it may be a superadmin,
      // and the guard refuses an id chosen for it.
      'createUser',
      // Reads, which hand out no credential.
      'getUser',
      'listUsers',
      // Ends the caller's own impersonation.
      'stopImpersonating',
      // A question about permissions; it changes nothing.
      'userHasPermission',
    ]);
  });
});
