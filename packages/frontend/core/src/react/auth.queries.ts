'use client';

import type { DeviceAccount, LoginDto } from '@oppenheimer/shared';
import {
  type QueryClient,
  type UseMutationOptions,
  type UseQueryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { CORE_CONFIG } from '../config';
import type { SocialAuthIntent, SocialProvider } from '../modules/auth/auth.client';
import { useOppenheimerApp } from './context';
import { featureFlagsQueryOptions } from './feature-flags.queries';
import { withCacheOnSuccess } from './mutations';
import { reconcileCacheOwner } from './persistence';
import { useQuery } from './query';
import { expireSession } from './query-client';
import { authKeys } from './query-keys';
import { usersKeys } from './users.queries';

export { authKeys };

export function useSessionRestore(
  options?: Omit<UseQueryOptions<string | null, Error>, 'queryKey' | 'queryFn'>,
) {
  const app = useOppenheimerApp();
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: authKeys.session(),
    queryFn: async () => {
      const userId = await app.auth.restoreSession();
      reconcileCacheOwner(queryClient, userId);

      // Start the flags request now that we know who is asking, so it runs
      // beside the first route's code rather than after the first screen has
      // rendered its defaults. Not awaited: flags never hold up the gate, and
      // a fresh persisted copy makes this a no-op.
      void queryClient.prefetchQuery(
        featureFlagsQueryOptions(app, userId ? 'signed-in' : 'anonymous'),
      );

      return userId;
    },
    // `restoreSession()` only rejects when the session lookup itself fails
    // (network/server error); a signed-out user resolves, so retries never
    // fire for them.
    retry: CORE_CONFIG.session.restoreRetries,
    retryDelay: (attempt) =>
      Math.min(
        CORE_CONFIG.session.restoreRetryBaseMs * 2 ** attempt,
        CORE_CONFIG.session.restoreRetryMaxMs,
      ),
    staleTime: Infinity,
    ...options,
  });
}

/**
 * What a social button hands the mutation. The `intent` is what separates the
 * login screen's button from the register screen's ({@link SocialAuthIntent}).
 */
export interface SocialLoginVariables {
  provider: SocialProvider;
  /** Defaults to `'sign-in'`. */
  intent?: SocialAuthIntent;
}

export function useSocialLogin(
  options?: Omit<UseMutationOptions<void, Error, SocialLoginVariables>, 'mutationFn'>,
) {
  const app = useOppenheimerApp();

  return useMutation<void, Error, SocialLoginVariables>({
    mutationFn: ({ provider, intent }) => app.auth.socialLogin(provider, intent),
    ...options,
  });
}

export function useLogin(options?: Omit<UseMutationOptions<void, Error, LoginDto>, 'mutationFn'>) {
  const app = useOppenheimerApp();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (dto: LoginDto) => app.auth.login(dto),
    ...withCacheOnSuccess(
      options,
      () => {
        queryClient.invalidateQueries({ queryKey: usersKeys.me() });
      },
      { across: 'accounts' },
    ),
  });
}

/**
 * Log out of the tab's account; the device's other accounts stay signed in.
 * Answers the account the tab moved to, or null when none is left and the
 * caller goes to sign-in.
 */
export function useLogout(
  options?: Omit<UseMutationOptions<DeviceAccount | null, Error, void>, 'mutationFn'>,
) {
  const app = useOppenheimerApp();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => app.auth.logout(),
    ...withCacheOnSuccess(
      options,
      () => {
        queryClient.clear();
      },
      { across: 'accounts' },
    ),
  });
}

/** Sign out of all accounts on this device, in every tab. */
export function useLogoutAll(options?: Omit<UseMutationOptions<void, Error, void>, 'mutationFn'>) {
  const app = useOppenheimerApp();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => app.auth.logoutAll(),
    ...withCacheOnSuccess(
      options,
      () => {
        queryClient.clear();
      },
      { across: 'accounts' },
    ),
  });
}

/** Changes queued per query client, so two switches never interleave. */
const accountChanges = new WeakMap<QueryClient, Promise<void>>();

/**
 * Act as another account of the device's, with nothing of the one before
 * left on screen. What is in flight is cancelled (an answer for the previous
 * account can no longer land), `change` moves the device (or signs an
 * account out), and the session is read afresh as whoever the device now
 * acts as. That read is what drops the previous account's cache
 * (`reconcileCacheOwner`, when the owner differs) and what the app's gates
 * wait on, so a screen of the next account mounts only once it has settled:
 * nothing is removed from under a mounted reader.
 *
 * Changes run one after another: a second switch waits for the first one's
 * session read to answer, so that answer (and any cookie it refreshes) lands
 * under the account it was asked as. When `change` throws, the session is
 * not read again and the error reaches the caller.
 */
export function useAccountChange(): (change: () => void | Promise<void>) => Promise<void> {
  const queryClient = useQueryClient();
  return (change) => {
    const run = async () => {
      await queryClient.cancelQueries();
      await change();
      await queryClient.resetQueries({ queryKey: authKeys.session() });
    };
    const next = (accountChanges.get(queryClient) ?? Promise.resolve()).then(run, run);
    accountChanges.set(
      queryClient,
      next.catch(() => {}),
    );
    return next;
  };
}

/**
 * Sign the account the app acts as out of the device, as a switch: the
 * session is read again afterwards, so a device that holds another account
 * moves to it, and one that holds none is signed out. What `useLogout`
 * does for the identity (analytics, error reports) runs inside it.
 */
export function useAccountSignOut(
  options?: Omit<UseMutationOptions<void, Error, void>, 'mutationFn'>,
) {
  const app = useOppenheimerApp();
  const change = useAccountChange();

  return useMutation({
    mutationFn: () => change(() => app.auth.logout()),
    ...options,
  });
}

/**
 * End a session the server has stopped honouring, from something that is not a
 * query: a terminal's stream closing as `unauthorized`, say. The query client
 * does the same for every 401 it sees; this is that path for the rest.
 */
export function useExpireSession(): () => void {
  const app = useOppenheimerApp();
  const queryClient = useQueryClient();
  return () => expireSession(app, queryClient);
}

export function useForgotPassword(
  options?: Omit<UseMutationOptions<void, Error, string>, 'mutationFn'>,
) {
  const app = useOppenheimerApp();

  return useMutation({
    mutationFn: (email: string) => app.auth.forgotPassword(email),
    ...options,
  });
}

/**
 * Send the signed-in account a new verification link. Answers the address it
 * went to. No cache to touch: the account reads as verified only once the
 * link is followed, which signs the browser in afresh.
 */
export function useSendVerificationEmail(
  options?: Omit<UseMutationOptions<string, Error, void>, 'mutationFn'>,
) {
  const app = useOppenheimerApp();

  return useMutation({
    mutationFn: () => app.auth.sendVerificationEmail(),
    ...options,
  });
}

export function useResetPassword(
  options?: Omit<
    UseMutationOptions<void, Error, { token: string; password: string }>,
    'mutationFn'
  >,
) {
  const app = useOppenheimerApp();

  return useMutation({
    mutationFn: ({ token, password }) => app.auth.resetPassword(token, password),
    ...options,
  });
}
