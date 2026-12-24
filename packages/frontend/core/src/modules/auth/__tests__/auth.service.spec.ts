import type { DeviceAccount } from '@oppenheimer/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveAccountService } from '../../active-account/active-account.service';
import { activeAccountStore } from '../../active-account/active-account.state';
import { ANALYTICS_EVENTS } from '../../analytics/analytics.events';
import { AnalyticsService } from '../../analytics/analytics.service';
import { NoopAnalyticsClient } from '../../analytics/noop-analytics.client';
import type { IStorageService } from '../../core/storage.service';
import { ErrorReportingService } from '../../error-reporting/error-reporting.service';
import { NoopErrorReportingClient } from '../../error-reporting/noop-error-reporting.client';
import type { AuthSession, IAuthClient } from '../auth.client';
import { AuthRepository } from '../auth.repository';
import { AuthService } from '../auth.service';
import { createAuthStore } from '../auth.state';

const SESSION: AuthSession = {
  user: {
    id: 'user-1',
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Lovelace',
    role: 'user',
    emailVerified: true,
  },
};

const account = (userId: string): DeviceAccount => ({
  userId,
  name: userId,
  email: `${userId}@example.com`,
  image: null,
  workspace: null,
  isDefault: true,
  sessionExpired: false,
});

function setup(session: AuthSession | null = SESSION) {
  const store = new Map<string, string>();

  const storage: IStorageService = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    remove: vi.fn(async (key: string) => {
      store.delete(key);
    }),
    clear: vi.fn(async () => {
      store.clear();
    }),
  };

  const analytics = new AnalyticsService(new NoopAnalyticsClient());
  vi.spyOn(analytics, 'capture');
  vi.spyOn(analytics, 'identify');
  vi.spyOn(analytics, 'reset');

  const client: IAuthClient = {
    signIn: async () => {},
    signUp: async () => {},
    signInSocial: async () => {},
    signOut: async () => {},
    getSession: async () => session,
    forgotPassword: async () => {},
    resetPassword: async () => {},
    sendVerificationEmail: async () => {},
    getAuthHeaders: async () => ({}),
  };
  const repository = new AuthRepository(client);
  vi.spyOn(repository, 'login');
  vi.spyOn(repository, 'socialLogin');
  vi.spyOn(repository, 'getSession');
  vi.spyOn(repository, 'sendVerificationEmail');

  const errors = new ErrorReportingService(new NoopErrorReportingClient());
  vi.spyOn(errors, 'setUser');

  // The device's accounts are planned per method below, so the source behind
  // the service is never asked.
  const unplanned = async (): Promise<never> => {
    throw new Error('The device accounts source was asked');
  };
  const accounts = new ActiveAccountService(
    { list: unplanned, signOut: unplanned, signOutAll: unplanned },
    activeAccountStore,
    analytics,
    errors,
    () => null,
  );
  const activeAccount = {
    resolve: vi
      .spyOn(accounts, 'resolve')
      .mockResolvedValue(session ? account(session.user.id) : null),
    beforeSignIn: vi.spyOn(accounts, 'beforeSignIn').mockResolvedValue(undefined),
    signInFailed: vi.spyOn(accounts, 'signInFailed').mockReturnValue(undefined),
    signOut: vi.spyOn(accounts, 'signOut').mockResolvedValue(null),
    signOutAll: vi.spyOn(accounts, 'signOutAll').mockResolvedValue(undefined),
  };

  const service = new AuthService(
    repository,
    createAuthStore(),
    analytics,
    storage,
    errors,
    accounts,
  );

  return { service, analytics, repository, storage, errors, activeAccount };
}

/** Lets the not-awaited identify/capture chain in `login()` settle. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('AuthService analytics', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('identifies the user and captures a sign-in on login', async () => {
    const { service, analytics } = setup();

    await service.login({ email: 'ada@example.com', password: 'pw' });
    await flush();

    expect(analytics.identify).toHaveBeenCalledWith('user-1', {
      email: 'ada@example.com',
      name: 'Ada Lovelace',
    });
    expect(analytics.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.USER_SIGNED_IN, {
      method: 'password',
    });
  });

  it('still captures the event when the session lookup fails', async () => {
    const { service, analytics, repository } = setup();
    vi.mocked(repository.getSession).mockRejectedValueOnce(new Error('offline'));

    await service.login({ email: 'ada@example.com', password: 'pw' });
    await flush();

    expect(analytics.identify).not.toHaveBeenCalled();
    expect(analytics.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.USER_SIGNED_IN, {
      method: 'password',
    });
  });

  it('identifies on session restore without emitting a sign-in', async () => {
    const { service, analytics } = setup();

    await service.restoreSession();

    expect(analytics.identify).toHaveBeenCalledWith('user-1', expect.anything());
    expect(analytics.capture).not.toHaveBeenCalled();
  });

  // The API refuses a provider identity it has never seen unless the caller
  // asks to register, so an intent dropped on the way through would turn the
  // register screen's Google button into one that can only ever fail.
  it.each([
    ['sign-up', 'sign-up'],
    ['a plain sign-in', undefined],
  ] as const)('passes the intent of %s through to the client', async (_, intent) => {
    const { service, repository } = setup();

    await service.socialLogin('google', intent);

    expect(repository.socialLogin).toHaveBeenCalledWith('google', intent);
  });

  it('captures the sign-in when an OAuth round-trip completes', async () => {
    const { service, analytics } = setup();

    await service.socialLogin('google');
    await service.restoreSession();

    expect(analytics.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.USER_SIGNED_IN, {
      method: 'google',
    });
  });

  it('does not re-emit the social sign-in on a later restore', async () => {
    const { service, analytics } = setup();

    await service.socialLogin('github');
    await service.restoreSession();
    vi.mocked(analytics.capture).mockClear();

    await service.restoreSession();

    expect(analytics.capture).not.toHaveBeenCalled();
  });

  it('drops the pending marker when the user signs in with a password instead', async () => {
    const { service, analytics } = setup();

    await service.socialLogin('google');
    await service.login({ email: 'ada@example.com', password: 'pw' });
    await flush();
    vi.mocked(analytics.capture).mockClear();

    await service.restoreSession();

    expect(analytics.capture).not.toHaveBeenCalled();
  });

  it('discards a pending identify when logout wins the race', async () => {
    const { service, analytics, repository } = setup();
    let resolveSession: (value: AuthSession) => void = () => {};
    vi.mocked(repository.getSession).mockReturnValueOnce(
      new Promise<AuthSession>((resolve) => {
        resolveSession = resolve;
      }),
    );

    await service.login({ email: 'ada@example.com', password: 'pw' });
    await service.logout();
    vi.mocked(analytics.capture).mockClear();

    // The login's session lookup only now comes back.
    resolveSession(SESSION);
    await flush();

    expect(analytics.identify).not.toHaveBeenCalled();
    expect(analytics.capture).not.toHaveBeenCalled();
  });

  it('captures the sign-out before clearing identity', async () => {
    const { service, analytics } = setup();
    const order: string[] = [];
    vi.mocked(analytics.capture).mockImplementation(() => {
      order.push('capture');
    });
    vi.mocked(analytics.reset).mockImplementation(() => {
      order.push('reset');
    });

    await service.logout();

    expect(order).toEqual(['capture', 'reset']);
  });

  it('expires a live session once, and leaves a signed-out store alone', async () => {
    const { service, analytics } = setup();
    await service.restoreSession();

    expect(service.expireSession()).toBe(true);
    expect(service.store.getState().isAuthenticated).toBe(false);
    expect(service.expireSession()).toBe(false);
    expect(analytics.reset).not.toHaveBeenCalled();
  });

  // Regression: an error report carrying the previous account on a shared
  // device, or the person's email reaching the error tracker.
  it('tells error reporting who is signed in, by id only, and forgets them on logout', async () => {
    const { service, errors } = setup();

    await service.restoreSession();
    expect(errors.setUser).toHaveBeenLastCalledWith('user-1');

    await service.logout();
    expect(errors.setUser).toHaveBeenLastCalledWith(null);
  });
});

describe('AuthService with several accounts on the device', () => {
  // Regression: Log out through Better Auth's sign-out, which `multiSession`
  // extends to every account on the device, signing the others out too.
  it('logs out of the tab’s account only, and stays signed in as the account the tab moved to', async () => {
    const { service, activeAccount, analytics } = setup();
    await service.restoreSession();
    activeAccount.signOut.mockResolvedValueOnce(account('user-2'));

    const next = await service.logout();

    expect(activeAccount.signOut).toHaveBeenCalledTimes(1);
    expect(activeAccount.signOutAll).not.toHaveBeenCalled();
    expect(next).toEqual(account('user-2'));
    expect(service.store.getState().isAuthenticated).toBe(true);
    expect(analytics.capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.USER_SIGNED_OUT);
  });

  it('signs out of every account on Sign out of all, and the tab is signed out', async () => {
    const { service, activeAccount } = setup();
    await service.restoreSession();

    await service.logoutAll();

    expect(activeAccount.signOutAll).toHaveBeenCalledTimes(1);
    expect(service.store.getState().isAuthenticated).toBe(false);
  });

  it('reads no session when no account is signed in on the device', async () => {
    const { service, repository } = setup(null);

    expect(await service.restoreSession()).toBeNull();
    expect(repository.getSession).not.toHaveBeenCalled();
  });

  // Regression: a sign-in from Add another account left the tab on the
  // account it was on, so the account just added was never shown.
  it('forgets the sign-in it marked when the password is refused', async () => {
    const { service, activeAccount, repository } = setup();
    vi.mocked(repository.login).mockRejectedValueOnce(new Error('invalid'));

    await expect(service.login({ email: 'ada@example.com', password: 'no' })).rejects.toThrow();

    expect(activeAccount.signInFailed).toHaveBeenCalledTimes(1);
    expect(activeAccount.resolve).not.toHaveBeenCalled();
  });

  it('settles the tab on the account a sign-in made, after marking the sign-in', async () => {
    const { service, activeAccount, repository } = setup();
    const order: string[] = [];
    activeAccount.beforeSignIn.mockImplementation(async () => {
      order.push('mark');
    });
    vi.mocked(repository.login).mockImplementation(async () => {
      order.push('sign-in');
    });
    activeAccount.resolve.mockImplementation(async () => {
      order.push('resolve');
      return account('user-1');
    });

    await service.login({ email: 'ada@example.com', password: 'pw' });

    expect(order).toEqual(['mark', 'sign-in', 'resolve']);
  });
});

describe('AuthService.sendVerificationEmail', () => {
  // Better Auth refuses any address but the session's (`EMAIL_MISMATCH`).
  // Regression: a stuck account whose first link expired had no way to ask
  // for another.
  it('sends the link to the signed-in account’s own address, and answers it', async () => {
    const { service, repository } = setup();

    await expect(service.sendVerificationEmail()).resolves.toBe('ada@example.com');
    expect(repository.sendVerificationEmail).toHaveBeenCalledWith('ada@example.com');
  });

  it('sends nothing without a session', async () => {
    const { service, repository } = setup(null);

    await expect(service.sendVerificationEmail()).rejects.toThrow();
    expect(repository.sendVerificationEmail).not.toHaveBeenCalled();
  });
});
