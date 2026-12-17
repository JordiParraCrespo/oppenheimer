import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { OppenheimerApp } from '../../di/oppenheimer-app';
import { useAccountChange, useSessionRestore } from '../auth.queries';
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
 * flight for the previous account landing in the new one's cache; a sign-out
 * that had cleared the cache, after which nothing read the session again and
 * the next account on the device stayed hidden; two quick switches whose
 * session reads crossed.
 */
function setup() {
  const device = { account: 'a' };
  const reads: string[] = [];
  const pending: Array<() => void> = [];
  let hold = false;
  const app = {
    auth: {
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
      return useAccountChange();
    },
    { wrapper },
  );
  return {
    device,
    reads,
    queryClient,
    change: () => result.current,
    holdReads: (on: boolean) => {
      hold = on;
    },
    releaseOne: () => pending.shift()?.(),
  };
}

describe('useAccountChange', () => {
  it('drops every read before the change and reads the session again after it', async () => {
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

    let cacheAtChange: unknown[] = [];
    await act(() =>
      change()(() => {
        cacheAtChange = queryClient
          .getQueryCache()
          .getAll()
          .map((query) => query.queryKey[0]);
        device.account = 'b';
      }),
    );
    release({ deployment: 'a' });

    expect(await inFlight).toMatchObject({ revert: true });
    expect(cacheAtChange).toEqual([authKeys.all[0]]);
    expect(reads).toEqual(['a', 'b']);
    expect(queryClient.getQueryData(authKeys.session())).toBe('b');
    expect(queryClient.getQueryData(capabilitiesKeys.deployment())).toBeUndefined();
    expect(queryClient.getQueryData(usersKeys.me())).toBeUndefined();
  });

  it('reads the session again when a sign-out already cleared the cache', async () => {
    const { device, reads, queryClient, change } = setup();
    await waitFor(() => expect(reads).toEqual(['a']));
    queryClient.clear();

    await act(() =>
      change()(() => {
        device.account = 'b';
      }),
    );

    expect(reads).toEqual(['a', 'b']);
    expect(queryClient.getQueryData(authKeys.session())).toBe('b');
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
