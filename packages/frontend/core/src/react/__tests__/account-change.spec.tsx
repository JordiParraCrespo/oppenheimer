import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { useAccountChange } from '../auth.queries';
import { capabilitiesKeys } from '../capabilities.queries';
import { authKeys } from '../query-keys';
import { usersKeys } from '../users.queries';

/**
 * Moving the app to another account of the device's: nothing the first
 * account read survives into the second, and the session is read again as the
 * new account.
 *
 * The regression: a switch that only invalidated, so every list drew the
 * previous account's rows until its refetch answered, and an answer still in
 * flight for the previous account landed in the new one's cache.
 */
describe('useAccountChange', () => {
  it('drops every read before the change and reads the session again after it', async () => {
    let account = 'a';
    const sessionReads: string[] = [];
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () => {
        useQuery({
          queryKey: authKeys.session(),
          queryFn: async () => {
            sessionReads.push(account);
            return account;
          },
          staleTime: Number.POSITIVE_INFINITY,
        });
        return useAccountChange();
      },
      { wrapper },
    );
    await waitFor(() => expect(sessionReads).toEqual(['a']));

    let cacheAtChange: unknown[] = [];
    await act(() =>
      result.current(() => {
        cacheAtChange = queryClient
          .getQueryCache()
          .getAll()
          .map((query) => query.queryKey[0]);
        account = 'b';
      }),
    );
    release({ deployment: 'a' });
    expect(await inFlight).toMatchObject({ revert: true });

    expect(cacheAtChange).toEqual([authKeys.all[0]]);
    expect(sessionReads).toEqual(['a', 'b']);
    expect(queryClient.getQueryData(authKeys.session())).toBe('b');
    expect(queryClient.getQueryData(capabilitiesKeys.deployment())).toBeUndefined();
    expect(queryClient.getQueryData(usersKeys.me())).toBeUndefined();
  });
});
