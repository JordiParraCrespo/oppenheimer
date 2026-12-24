import { TELEGRAM_ACCOUNTS_MAX } from '@oppenheimer/shared/schemas/telegram';
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { accountHandle } from '../screens/telegram-settings/lib/account-handle';
import { connectRefusal } from '../screens/telegram-settings/lib/connect-refusal';

const t = ((key: string, words?: object) =>
  words ? `${key} ${Object.values(words).join(' ')}` : key) as unknown as TFunction;

/** The button that adds one more is off with a reason, the limit's before the missing host's. */
describe('connectRefusal', () => {
  it('says the limit, then that no host is paired, else nothing', () => {
    expect(connectRefusal({ accounts: TELEGRAM_ACCOUNTS_MAX, hosts: 0 }, t)).toBe(
      `settings.telegram.atLimit ${TELEGRAM_ACCOUNTS_MAX}`,
    );
    expect(connectRefusal({ accounts: 0, hosts: 0 }, t)).toBe('settings.telegram.noHosts');
    expect(connectRefusal({ accounts: 0, hosts: 1 }, t)).toBeUndefined();
  });
});

/** A bot still connecting has no username yet; one that failed before is not "not checked yet". */
describe('accountHandle', () => {
  it('is the username, else that it is not checked yet while connecting', () => {
    expect(accountHandle({ username: 'my_bot', status: 'connecting' }, t)).toBe('@my_bot');
    expect(accountHandle({ username: null, status: 'connecting' }, t)).toBe(
      'settings.telegram.notCheckedYet',
    );
    expect(accountHandle({ username: null, status: 'connected' }, t)).toBeNull();
  });
});
