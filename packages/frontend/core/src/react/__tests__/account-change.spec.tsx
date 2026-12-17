import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { OppenheimerApp } from '../../di/oppenheimer-app';
import { useAccountChange, useAccountSignOut, useSessionRestore } from '../auth.queries';
import { capabilitiesKeys } from '../capabilities.queries';
import { OppenheimerProvider } from '../context';
import { authKeys } from '../query-keys';
import { usersKeys } from '../users.queries';

/**
 * Moving the app to another account of the device's: nothing the first
 * account read survives into the second, and the session is read again as the
 * new account.
 *
 * The regressions: a switch that only invalidated, so every list drew the
 * previous account's rows until its refetch answered; an answer still in
 * flight for the previous account landing in the new one's cache; a switch
 * that dropped the cache's owner marker itself, so the session read dropped
 * everything again, the next account's first reads included; a sign-out that
 * cleared the cache, after which nothing read the session again and the next
 * account on the device stayed hidden; two quick switches whose session reads
 * crossed.
 */
function setup() {
  const device = { account: 'a' };
  const reads: string[] = [];
  const pending: Array<() => void> = [];
  let hold = false;
  const logout = vi.fn(async () => {
    device.account = 'b';
  });
  const app = {
    auth: {
      logout,
      restoreSession: vi.fn(async () => {
        const asked = device.account;
        if (hold) await new Promise<void>((resolve) => pending.push(resolve));
        reads.push(asked);
        return asked;
      }),
    },
    featureFlags: { get: vi.fn().mockResolvedValue({}) },
  } as unknown as OppenheimerApp;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
    </QueryClientProvider>
  );
  const { result } = renderHook(
    () => {
      useSessionRestore();
      return { change: useAccountChange(), signOut: useAccountSignOut() };
    },
    { wrapper },
  );
  return {
    device,
    reads,
    queryClient,
    logout,
    change: () => result.current.change,
    signOut: () => result.current.signOut,
    holdReads: (on: boolean) => {
      hold = on;
    },
    releaseOne: () => pending.shift()?.(),
  };
}

describe('useAccountChange', () => {
  it('drops the previous account’s reads with the session read, and keeps the next one’s', async () => {
    const { device, reads, queryClient, change } = setup();
    await waitFor(() => expect(reads).toEqual(['a']));
    queryClient.setQueryData(usersKeys.me(), { id: 'a' });
    let release: (value: unknown) => void = () => {};
    const inFlight = queryClient
      .fetchQuery({
        queryKey: capabilitiesKeys.deployment(),
        queryFn: () =>
          new Promise<unknown>((resolve) => {
            release = resolve;
          }),
      })
      .catch((error: unknown) => error);

    await act(() =>
      change()(() => {
        device.account = 'b';
      }),
    );
    release({ deployment: 'a' });
    queryClient.setQueryData(usersKeys.me(), { id: 'b' });
    await act(async () => {});

    expect(await inFlight).toMatchObject({ revert: true });
    expect(reads).toEqual(['a', 'b']);
    expect(queryClient.getQueryData(authKeys.session())).toBe('b');
    expect(queryClient.getQueryData(capabilitiesKeys.deployment())).toBeUndefined();
    expect(queryClient.getQueryData(usersKeys.me())).toEqual({ id: 'b' });
  });

  it('signs out and reads the session again as the account the device moved to', async () => {
    const { reads, queryClient, signOut, logout } = setup();
    await waitFor(() => expect(reads).toEqual(['a']));
    queryClient.setQueryData(usersKeys.me(), { id: 'a' });

    await act(() => signOut().mutateAsync());

    expect(logout).toHaveBeenCalledTimes(1);
    expect(reads).toEqual(['a', 'b']);
    expect(queryClient.getQueryData(usersKeys.me())).toBeUndefined();
  });

  it('leaves the session alone when the sign-out is refused, and says so', async () => {
    const { reads, signOut, logout } = setup();
    await waitFor(() => expect(reads).toEqual(['a']));
    logout.mockRejectedValueOnce(new Error('refused'));

    await act(() => expect(signOut().mutateAsync()).rejects.toThrow('refused'));

    expect(reads).toEqual(['a']);
  });

  it('runs a second switch only once the first one’s session read has answered', async () => {
    const { device, reads, change, holdReads, releaseOne } = setup();
    await waitFor(() => expect(reads).toEqual(['a']));
    holdReads(true);

    let toB: Promise<void> = Promise.resolve();
    let toC: Promise<void> = Promise.resolve();
    act(() => {
      toB = change()(() => {
        device.account = 'b';
      });
      toC = change()(() => {
        device.account = 'c';
      });
    });
    await waitFor(() => expect(device.account).toBe('b'));
    await act(async () => {
      releaseOne();
      await toB;
    });
    await waitFor(() => expect(device.account).toBe('c'));
    await act(async () => {
      releaseOne();
      await toC;
    });

    expect(reads).toEqual(['a', 'b', 'c']);
  });
});
