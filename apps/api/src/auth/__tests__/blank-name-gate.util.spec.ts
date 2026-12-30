import { APIError } from 'better-auth/api';
import { refuseBlankName } from '../infrastructure/blank-name-gate.util';

/** What breaks this: an account called "   " made by calling Better Auth's route directly. */
describe('refuseBlankName', () => {
  const named = { name: 'Ada Lovelace', firstName: 'Ada', lastName: 'Lovelace' };

  it.each(['name', 'firstName', 'lastName'])('refuses a %s of spaces', (field) => {
    for (const path of ['/sign-up/email', '/update-user']) {
      expect(() => refuseBlankName(path, { ...named, [field]: ' \t ' })).toThrow(APIError);
    }
  });

  it('takes a name, and an update that names nothing', () => {
    expect(() => refuseBlankName('/sign-up/email', named)).not.toThrow();
    expect(() => refuseBlankName('/update-user', { image: null })).not.toThrow();
  });

  // An administrator's one-word name is stored with an empty last name.
  it('leaves the other routes alone', () => {
    expect(() => refuseBlankName('/admin/create-user', { lastName: '' })).not.toThrow();
    expect(() => refuseBlankName(undefined, undefined)).not.toThrow();
  });
});
