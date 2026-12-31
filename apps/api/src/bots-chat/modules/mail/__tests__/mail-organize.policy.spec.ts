import { MAIL_ORGANIZE_MAX } from '@oppenheimer/shared';
import { organizesTooMany } from '../domain/mail-organize.policy';

describe('organizesTooMany', () => {
  it('takes as many as one call may change, and not one more', () => {
    expect(organizesTooMany(MAIL_ORGANIZE_MAX)).toBe(false);
    expect(organizesTooMany(MAIL_ORGANIZE_MAX + 1)).toBe(true);
  });
});
