import { GMAIL_ACCOUNTS_MAX } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { canConnectAnotherGmailAccount } from '../domain/gmail-accounts.policy';

describe('canConnectAnotherGmailAccount', () => {
  // What breaks this: the last account refused, or one more than the cap let in.
  it('lets one in up to the cap, and none past it', () => {
    expect(canConnectAnotherGmailAccount(0)).toBe(true);
    expect(canConnectAnotherGmailAccount(GMAIL_ACCOUNTS_MAX - 1)).toBe(true);
    expect(canConnectAnotherGmailAccount(GMAIL_ACCOUNTS_MAX)).toBe(false);
  });
});
