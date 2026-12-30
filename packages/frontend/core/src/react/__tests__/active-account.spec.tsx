import type { DeviceAccount } from '@oppenheimer/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testKernel } from '../../__tests__/test-kernel';
import { activeAccountStore } from '../../modules/active-account/active-account.state';
import { unsavedInput } from '../../modules/active-account/unsaved-input';
import { withTabAccount } from '../../modules/core/server-event-stream';
import { useActiveAccountSync, useUnsavedInput } from '../active-account.queries';
import { OppenheimerProvider } from '../context';
import { ACROSS_ACCOUNTS, createQueryClient } from '../query-client';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const deviceAccount = (userId: string): DeviceAccount => ({
  userId,
  name: userId,
  email: `${userId}@example.com`,
  image: null,
  workspace: null,
  isDefault: true,
  sessionExpired: false,
});
const KEY = ['sessions', 'list'] as const;

function setup() {
  const app = testKernel();
  app.auth.store.setState({ isAuthenticated: true });
  const auth = { expireSession: vi.spyOn(app.auth, 'expireSession').mockReturnValue(true) };
  const stopListening = vi.fn();
  const listen = vi.spyOn(app.activeAccount, 'listen').mockReturnValue(stopListening);
  const activeAccount = {
    recover: vi.spyOn(app.activeAccount, 'recover').mockRejectedValue(new Error('not planned')),
  };
  const queryClient = createQueryClient(app);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
    </QueryClientProvider>
  );
  return { queryClient, wrapper, activeAccount, auth, listen, stopListening };
}

beforeEach(() => {
  activeAccountStore.setState({ accountId: A, accounts: [], notice: null });
});

describe('switching the tab’s account', () => {
  // Regression: a refetch or a stale entry drawing the previous account's rows
  // under the new one until it answered.
  it('clears the cache, so nothing of the previous account is read under the next', () => {
    const { queryClient, wrapper } = setup();
    renderHook(() => useActiveAccountSync(), { wrapper });
    queryClient.setQueryData(KEY, ['a-session']);

    act(() => activeAccountStore.setState({ accountId: B }));

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(queryClient.getQueryData(KEY)).toBeUndefined();
  });

  it('listens to the device’s other tabs once while mounted, and follows neither after', () => {
    const { queryClient, wrapper, auth, listen, stopListening } = setup();
    const { rerender, unmount } = renderHook(() => useActiveAccountSync(), { wrapper });
    rerender();
    expect(listen).toHaveBeenCalledTimes(1);
    expect(stopListening).not.toHaveBeenCalled();
    act(() => listen.mock.calls[0]?.[0]());
    expect(auth.expireSession).toHaveBeenCalledTimes(1);

    unmount();
    expect(stopListening).toHaveBeenCalledTimes(1);
    queryClient.setQueryData(KEY, ['a-session']);
    const clear = vi.spyOn(queryClient, 'clear');
    activeAccountStore.setState({ accountId: B });
    expect(clear).not.toHaveBeenCalled();
  });

  it('drops an answer to a request made as the previous account', async () => {
    const { queryClient } = setup();
    let answer: (rows: string[]) => void = () => {};
    const asked = queryClient.fetchQuery({
      queryKey: KEY,
      queryFn: () => new Promise<string[]>((resolve) => (answer = resolve)),
    });

    activeAccountStore.setState({ accountId: B });
    answer(['a-session']);
    await asked;

    expect(queryClient.getQueryData(KEY)).toBeUndefined();
    activeAccountStore.setState({ accountId: A });
    expect(queryClient.getQueryData(KEY)).toEqual(['a-session']);
  });

  // Regression: a write sent as one account that settled after a switch ran
  // its cache update, or its optimistic rollback on a failure, into the next
  // account's cache.
  it('runs none of a write’s own callbacks once the tab has switched since it was sent', async () => {
    const { queryClient } = setup();
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onSettled = vi.fn();
    const send = (answer: Promise<string>) =>
      queryClient
        .getMutationCache()
        .build(queryClient, { mutationFn: () => answer, onSuccess, onError, onSettled })
        .execute(undefined)
        .catch(() => {});

    let succeed: (value: string) => void = () => {};
    const succeeded = send(new Promise((resolve) => (succeed = resolve)));
    activeAccountStore.setState({ accountId: B });
    succeed('a');
    await succeeded;

    let fail: (error: Error) => void = () => {};
    const failed = send(new Promise((_, reject) => (fail = reject)));
    activeAccountStore.setState({ accountId: A });
    fail(new Error('refused'));
    await failed;

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(onSettled).not.toHaveBeenCalled();
  });

  it('still runs them for a write that is what moves the tab (signing in, logging out)', async () => {
    const { queryClient } = setup();
    const onSuccess = vi.fn();
    const done = queryClient
      .getMutationCache()
      .build(queryClient, {
        mutationFn: async () => {
          activeAccountStore.setState({ accountId: B });
          return 'moved';
        },
        onSuccess,
        meta: ACROSS_ACCOUNTS,
      })
      .execute(undefined);

    await done;
    expect(onSuccess).toHaveBeenCalledOnce();
  });

  // Regression: an account signed out in another tab sent this tab to /login
  // although the device still had another account signed in.
  it('moves to another account on AUTH_003 instead of ending the session', async () => {
    const { queryClient, activeAccount, auth } = setup();
    activeAccount.recover.mockResolvedValue(deviceAccount(B));

    await queryClient
      .fetchQuery({
        queryKey: KEY,
        queryFn: () =>
          Promise.reject(Object.assign(new Error('gone'), { status: 401, code: 'AUTH_003' })),
      })
      .catch(() => {});
    await Promise.resolve();

    expect(activeAccount.recover).toHaveBeenCalledTimes(1);
    expect(auth.expireSession).not.toHaveBeenCalled();
  });
});

describe('a refused account whose device list cannot be read', () => {
  // Regression: a dropped connection while recovering read as "no account
  // left" and signed the tab out.
  it('leaves the tab signed in', async () => {
    const { queryClient, activeAccount, auth } = setup();
    activeAccount.recover.mockRejectedValue(new Error('offline'));

    await queryClient
      .fetchQuery({
        queryKey: KEY,
        queryFn: () =>
          Promise.reject(Object.assign(new Error('gone'), { status: 401, code: 'AUTH_003' })),
      })
      .catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(auth.expireSession).not.toHaveBeenCalled();
  });
});

describe('unsaved input before a switch', () => {
  // Regression: a switch remounts every screen, so an editor's unsaved text
  // was thrown away without a word.
  it('is reported while an editor holds text saved nowhere, and not once it is saved or gone', () => {
    const { rerender, unmount } = renderHook(({ dirty }) => useUnsavedInput(dirty), {
      initialProps: { dirty: true },
    });
    expect(unsavedInput.any()).toBe(true);

    rerender({ dirty: false });
    expect(unsavedInput.any()).toBe(false);

    rerender({ dirty: true });
    unmount();
    expect(unsavedInput.any()).toBe(false);
  });
});

describe('the live streams', () => {
  it('name the tab’s account in the query, since an EventSource sends no header', () => {
    expect(withTabAccount('/api/v1/events')).toBe(`/api/v1/events?account=${A}`);
    expect(withTabAccount('/api/v1/bots/x/stream?since=1')).toBe(
      `/api/v1/bots/x/stream?since=1&account=${A}`,
    );
  });
});
