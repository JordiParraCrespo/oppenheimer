import type { DeviceAccount } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testKernel } from '../../../__tests__/test-kernel';
import type { DeviceAccountsSource } from '../active-account.repository';

/**
 * A platform that keeps each account's cookie itself (the phone app) hands
 * the kernel its own list of the device's accounts and its own sign-out.
 *
 * The regression: the kernel always asked the API's façade, which reads the
 * cookies a request carries; the phone sends one account's cookie at a time,
 * so it saw one account, and a sign-out left the phone believing nobody was
 * signed in while other accounts were.
 */
const account = (userId: string, isDefault: boolean): DeviceAccount => ({
  userId,
  name: userId,
  email: `${userId}@example.com`,
  image: null,
  workspace: null,
  isDefault,
  sessionExpired: false,
});

describe('a device accounts source the platform hands in', () => {
  it('is what the kernel lists, switches through and signs out with', async () => {
    const accounts = [account('a', false), account('b', true)];
    const source: DeviceAccountsSource = {
      list: vi.fn(async () => accounts),
      signOut: vi.fn(async () => [account('a', true)]),
      signOutAll: vi.fn(async () => {}),
    };
    const app = testKernel({ deviceAccounts: source });

    expect((await app.activeAccount.resolve())?.userId).toBe('b');
    app.activeAccount.switchTo('a');
    app.activeAccount.switchTo('b');
    const next = await app.activeAccount.signOut();

    expect(source.signOut).toHaveBeenCalledWith('b');
    expect(next?.userId).toBe('a');
    expect(app.activeAccount.store.getState().accountId).toBe('a');
  });
});
