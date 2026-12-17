import type { DeviceAccount } from '@oppenheimer/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalyticsService } from '../../analytics/analytics.service';
import type { ErrorReportingService } from '../../error-reporting/error-reporting.service';
import { accountStorage } from '../account-storage';
import type { ActiveAccountRepository } from '../active-account.repository';
import {
  ActiveAccountService,
  type BroadcastChannelLike,
  type DeviceAccountsMessage,
  pickAccount,
} from '../active-account.service';
import {
  activeAccountStore,
  DEVICE_LAST_ACCOUNT_KEY,
  TAB_ACCOUNT_KEY,
} from '../active-account.state';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function account(userId: string, extra: Partial<DeviceAccount> = {}): DeviceAccount {
  return {
    userId,
    name: userId.slice(0, 1),
    email: `${userId.slice(0, 1)}@example.com`,
    image: null,
    workspace: null,
    isDefault: false,
    sessionExpired: false,
    ...extra,
  };
}

/** Every tab of the test's device, joined as `BroadcastChannel` joins them. */
function deviceChannels() {
  const open = new Set<BroadcastChannelLike>();
  return () => {
    const channel: BroadcastChannelLike = {
      onmessage: null,
      postMessage(message: DeviceAccountsMessage) {
        for (const other of open) {
          if (other !== channel) other.onmessage?.({ data: message } as MessageEvent);
        }
      },
      close: () => open.delete(channel),
    };
    open.add(channel);
    return channel;
  };
}

function setup(accounts: DeviceAccount[], channels = deviceChannels()) {
  const repository = {
    list: vi.fn(async () => accounts),
    signOut: vi.fn(async (id: string) => accounts.filter((row) => row.userId !== id)),
    signOutAll: vi.fn(async () => undefined),
  };
  const analytics = { reset: vi.fn(), capture: vi.fn(), identify: vi.fn() };
  const errors = { setUser: vi.fn() };
  const service = new ActiveAccountService(
    repository as unknown as ActiveAccountRepository,
    activeAccountStore,
    analytics as unknown as AnalyticsService,
    errors as unknown as ErrorReportingService,
    channels,
  );
  return { service, repository, analytics };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  activeAccountStore.setState({ accountId: null, accounts: [], notice: null });
});

afterEach(() => vi.restoreAllMocks());

describe('pickAccount', () => {
  const device = [
    account(A, { isDefault: true }),
    account(B),
    account(C, { sessionExpired: true }),
  ];

  it('keeps the tab’s own account while it is signed in on the device', () => {
    expect(pickAccount(device, { tab: B, last: A, takeDefault: false })?.userId).toBe(B);
  });

  it('opens a new tab as the account last switched to on the device', () => {
    expect(pickAccount(device, { tab: null, last: B, takeDefault: false })?.userId).toBe(B);
  });

  // Regression: acting as an account whose session ended, which every request answers 401.
  it('never picks an account whose session expired, and falls to the default', () => {
    expect(pickAccount(device, { tab: C, last: C, takeDefault: false })?.userId).toBe(A);
  });

  it('takes the default after a sign-in, whatever the tab was on', () => {
    expect(pickAccount(device, { tab: B, last: B, takeDefault: true })?.userId).toBe(A);
  });

  it('is nobody on a device with no account signed in', () => {
    expect(pickAccount([], { tab: A, last: A, takeDefault: false })).toBeNull();
  });
});

describe('ActiveAccountService', () => {
  it('falls to the default when the tab’s account left the device, and says which', async () => {
    sessionStorage.setItem(TAB_ACCOUNT_KEY, B);
    const { service } = setup([account(A, { isDefault: true })]);

    const picked = await service.resolve();

    expect(picked?.userId).toBe(A);
    expect(activeAccountStore.getState().accountId).toBe(A);
    expect(activeAccountStore.getState().notice).toEqual({ kind: 'fell-back', account: picked });
  });

  it('keeps the tab in sessionStorage and the device’s last in localStorage', async () => {
    const { service } = setup([account(A, { isDefault: true }), account(B)]);
    await service.resolve();

    service.switchTo(B);

    expect(sessionStorage.getItem(TAB_ACCOUNT_KEY)).toBe(B);
    expect(localStorage.getItem(DEVICE_LAST_ACCOUNT_KEY)).toBe(B);
  });

  it('refuses to switch to an account that is not signed in on the device', async () => {
    const { service } = setup([
      account(A, { isDefault: true }),
      account(B, { sessionExpired: true }),
    ]);
    await service.resolve();

    service.switchTo(B);
    service.switchTo(C);

    expect(activeAccountStore.getState().accountId).toBe(A);
  });

  it('says whether a sign-in from this tab added an account or found one already here', async () => {
    const first = setup([account(A, { isDefault: true })]);
    await first.service.beforeSignIn();
    const added = setup([account(A), account(B, { isDefault: true })]);
    await added.service.resolve();
    expect(activeAccountStore.getState()).toMatchObject({
      accountId: B,
      notice: { kind: 'added', account: { userId: B } },
    });

    await added.service.beforeSignIn();
    const again = setup([account(A, { isDefault: true }), account(B)]);
    await again.service.resolve();
    expect(activeAccountStore.getState()).toMatchObject({
      accountId: A,
      notice: { kind: 'already-added', account: { userId: A } },
    });
  });

  // Regression: a sign-in from Add another account that failed (a wrong
  // password, a provider that sent the person back) left the tab to take the
  // device's default on its next restore, and say it had been added.
  it('stays on the tab’s account when a sign-in it started did not land', async () => {
    sessionStorage.setItem(TAB_ACCOUNT_KEY, B);
    const device = [account(A, { isDefault: true }), account(B)];
    const { service } = setup(device);
    await service.beforeSignIn();

    await service.resolve();

    expect(activeAccountStore.getState()).toMatchObject({ accountId: B, notice: null });
  });

  // Regression: signing in as the account that was already the device's
  // default changed nothing the tab could compare, so it stayed on its own
  // account after the person had just signed in as another.
  it('takes the account a sign-in landed as, even the default it already was', async () => {
    sessionStorage.setItem(TAB_ACCOUNT_KEY, B);
    const device = [account(A, { isDefault: true }), account(B)];
    const password = setup(device);
    await password.service.beforeSignIn();
    await password.service.resolve({ signedIn: true });
    expect(activeAccountStore.getState().accountId).toBe(A);

    sessionStorage.setItem(TAB_ACCOUNT_KEY, B);
    const provider = setup(device);
    await provider.service.beforeSignIn();
    provider.service.confirmSignIn();
    await provider.service.resolve();
    expect(activeAccountStore.getState().accountId).toBe(A);
  });

  it('forgets a sign-in that failed in the tab, so a later restore keeps the tab’s account', async () => {
    sessionStorage.setItem(TAB_ACCOUNT_KEY, B);
    const before = setup([account(A, { isDefault: true }), account(B)]);
    await before.service.beforeSignIn();
    before.service.signInFailed();

    // Another tab signs a third account in meanwhile, which becomes the default.
    const after = setup([account(A), account(B), account(C, { isDefault: true })]);
    await after.service.resolve();

    expect(activeAccountStore.getState().accountId).toBe(B);
  });

  it('hands the state kept before accounts to the device’s first account, once', async () => {
    localStorage.setItem('oppenheimer.sidebar.pins', '["s1"]');
    localStorage.setItem('theme', 'dark');
    const { service } = setup([account(A, { isDefault: true }), account(B)]);

    await service.resolve();
    localStorage.setItem('oppenheimer.sidebar.pins', '["late"]');
    await service.resolve();

    expect(localStorage.getItem(`${A}:oppenheimer.sidebar.pins`)).toBe('["s1"]');
    expect(localStorage.getItem(`${B}:oppenheimer.sidebar.pins`)).toBeNull();
    expect(localStorage.getItem('theme')).toBe('dark');
  });

  // Regression: the original was removed before its longer, account-scoped
  // copy was written, so a store at its quota lost the draft for good.
  it('keeps the state from before accounts when its copy does not fit, and hands it over later', async () => {
    localStorage.setItem('oppenheimer.new-session.draft', 'half a thought');
    const { service } = setup([account(A, { isDefault: true })]);
    const store = Storage.prototype.setItem;
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key.startsWith(`${A}:`)) throw new DOMException('full', 'QuotaExceededError');
      store.call(this, key, value);
    });

    await service.resolve();
    expect(localStorage.getItem('oppenheimer.new-session.draft')).toBe('half a thought');

    setItem.mockRestore();
    // By the later start another account is the device's default: the
    // hand-over still finishes for the account it began for.
    const later = setup([account(A), account(B, { isDefault: true })]);
    await later.service.resolve();
    expect(localStorage.getItem(`${A}:oppenheimer.new-session.draft`)).toBe('half a thought');
    expect(localStorage.getItem(`${B}:oppenheimer.new-session.draft`)).toBeNull();
    expect(localStorage.getItem('oppenheimer.new-session.draft')).toBeNull();
  });

  it('logs out of the tab’s account only, moving the tab to the device’s default', async () => {
    const { service, repository } = setup([account(A, { isDefault: true }), account(B)]);
    await service.resolve();

    const next = await service.signOut();

    expect(repository.signOut).toHaveBeenCalledWith(A);
    expect(repository.signOutAll).not.toHaveBeenCalled();
    expect(next?.userId).toBe(B);
    expect(activeAccountStore.getState()).toMatchObject({
      accountId: B,
      notice: { kind: 'signed-out', account: { userId: B } },
    });
  });

  it('moves another tab off an account signed out elsewhere, and leaves a tab on another account', async () => {
    const channels = deviceChannels();
    const here = setup([account(A, { isDefault: true }), account(B)], channels);
    const otherTab = channels();
    const signedOutEverywhere = vi.fn();
    const stop = here.service.listen(signedOutEverywhere);
    await here.service.resolve();
    here.service.switchTo(B);
    here.repository.list.mockResolvedValue([account(A, { isDefault: true })]);

    otherTab.postMessage({ type: 'signed-out', userId: B });
    await flush();

    expect(activeAccountStore.getState()).toMatchObject({
      accountId: A,
      notice: { kind: 'fell-back', account: { userId: A } },
    });
    expect(signedOutEverywhere).not.toHaveBeenCalled();
    stop();
  });

  it('signs this tab out when every account was signed out in another tab', async () => {
    const channels = deviceChannels();
    const here = setup([account(A, { isDefault: true })], channels);
    const otherTab = channels();
    const signedOutEverywhere = vi.fn();
    here.service.listen(signedOutEverywhere);
    await here.service.resolve();

    otherTab.postMessage({ type: 'signed-out-all' });

    expect(signedOutEverywhere).toHaveBeenCalledTimes(1);
    expect(activeAccountStore.getState().accountId).toBeNull();
  });
});

describe('accountStorage', () => {
  it('scopes every key by the tab’s account, so no account reads another’s', () => {
    activeAccountStore.setState({ accountId: A });
    accountStorage.setItem('oppenheimer.new-session.draft', 'for A');
    activeAccountStore.setState({ accountId: B });

    expect(accountStorage.getItem('oppenheimer.new-session.draft')).toBeNull();
    expect(localStorage.getItem(`${A}:oppenheimer.new-session.draft`)).toBe('for A');
  });

  it('keeps nothing while no account is known', () => {
    accountStorage.setItem('oppenheimer.x', 'lost');
    expect(localStorage.length).toBe(0);
  });
});
