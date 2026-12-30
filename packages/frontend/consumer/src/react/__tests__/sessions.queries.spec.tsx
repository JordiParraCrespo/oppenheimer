import { defaultQueryClientOptions, OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import type { SessionEntity } from '../../modules/sessions/session.entity';
import { sessionEntity } from '../../testing';
import { sessionsKeys } from '../sessions.keys';
import {
  useAcknowledgeSessionReport,
  useCloseSession,
  useCloseSessionWindow,
  useCreateSession,
  useOpenSessionWindow,
  useRenameSession,
  useRestartSession,
  useRetrySession,
  useSessionAgentMissing,
  useSessionOpening,
  useSessionStartProgress,
  useSessions,
  useSessionsById,
  useSessionWindows,
  useSetSessionsHidden,
  useSuspenseSession,
  watchSessionStart,
} from '../sessions.queries';
import { fakeKernel } from './fake-kernel';

/**
 * A session the console reads as `starting` has to be read again: nothing
 * pushes its lifecycle yet, and without a second read the screen sat on the
 * provisioning pane until a reload, long after the host had opened the PTY.
 * Once it is not starting, the reads stop.
 */

// Only what the hooks read; the entity's own getters are tested beside it.
const starting = { id: 's-1', isProvisioning: true } as SessionEntity;
const open = { id: 's-1', isProvisioning: false } as SessionEntity;

function setup(
  service: {
    findById?: unknown;
    findAll?: unknown;
    acknowledgeReport?: unknown;
    close?: unknown;
    startProgress?: unknown;
    create?: unknown;
    rename?: unknown;
    restart?: unknown;
    retry?: unknown;
    listWindows?: unknown;
    openWindow?: unknown;
    closeWindow?: unknown;
    setHidden?: unknown;
  },
  // The console's own defaults, for the specs whose rule is its stale window.
  defaultOptions: ConstructorParameters<typeof QueryClient>[0] = {
    defaultOptions: { queries: { retry: false } },
  },
) {
  const app = fakeKernel({ [TOKENS.SessionsService]: service });
  const queryClient = new QueryClient(defaultOptions);
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  // A Suspense read renders nothing until it answers: `result.current` is
  // null until then.
  function suspended({ children }: { children: ReactNode }) {
    return wrapper({ children: <Suspense>{children}</Suspense> });
  }
  return { wrapper, suspended, queryClient };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('useSuspenseSession', () => {
  it('reads a starting session again until the host has opened it, then stops', async () => {
    const findById = vi.fn().mockResolvedValueOnce(starting).mockResolvedValue(open);
    const { suspended } = setup({ findById });
    const { result } = renderHook(() => useSuspenseSession('s-1'), { wrapper: suspended });

    await waitFor(() => expect(result.current?.data.isProvisioning).toBe(false), {
      timeout: 5_000,
    });
    const reads = findById.mock.calls.length;
    await pause(2_500);
    expect(findById).toHaveBeenCalledTimes(reads);
  }, 10_000);

  /**
   * TanStack Query pauses an interval while the document is hidden unless the
   * poll says otherwise, and a start launched from a tab the reader then
   * leaves is exactly the case: the pane came back frozen on a step that had
   * finished a minute before.
   */
  it('keeps reading a starting session while the tab is hidden', async () => {
    focusManager.setFocused(false);
    try {
      const findById = vi.fn().mockResolvedValue(starting);
      const { suspended } = setup({ findById });
      renderHook(() => useSuspenseSession('s-1'), { wrapper: suspended });

      await waitFor(() => expect(findById.mock.calls.length).toBeGreaterThanOrEqual(2), {
        timeout: 5_000,
      });
    } finally {
      focusManager.setFocused(undefined);
    }
  }, 10_000);

  it('does not poll a session that was never starting', async () => {
    const findById = vi.fn().mockResolvedValue(open);
    const { suspended } = setup({ findById });
    const { result } = renderHook(() => useSuspenseSession('s-1'), { wrapper: suspended });

    await waitFor(() => expect(result.current?.data).toBe(open));
    await pause(2_500);
    expect(findById).toHaveBeenCalledTimes(1);
  }, 10_000);
});

describe('useSessions', () => {
  /**
   * The entities are classes, which the query's default sharing does not look
   * into: every poll handed every reader a new object per row, and the
   * sidebar re-rendered all of its rows every two seconds.
   */
  it('keeps the rows, and the details, of a poll that changed nothing', async () => {
    // Real class instances: a plain object literal would pass on the default
    // sharing alone and prove nothing.
    const poll = (provisioning: boolean): SessionEntity[] => [
      sessionEntity({ id: 's-2' }),
      sessionEntity({ id: 's-1', lifecycle: provisioning ? 'starting' : 'open' }),
    ];
    const findAll = vi
      .fn()
      .mockResolvedValueOnce(poll(true))
      .mockResolvedValueOnce(poll(true))
      .mockResolvedValue(poll(false));
    const { wrapper, queryClient } = setup({ findAll });
    const { result } = renderHook(() => useSessions(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const first = result.current.data;
    const detail = queryClient.getQueryData(sessionsKeys.detail('s-2'));

    await waitFor(() => expect(findAll).toHaveBeenCalledTimes(2), { timeout: 5_000 });
    expect(result.current.data).toBe(first);

    await waitFor(() => expect(result.current.data?.[1]?.isProvisioning).toBe(false), {
      timeout: 5_000,
    });
    expect(result.current.data).not.toBe(first);
    expect(result.current.data?.[0]).toBe(first?.[0]);
    expect(queryClient.getQueryData(sessionsKeys.detail('s-2'))).toBe(detail);
  }, 10_000);

  it('reads the list again while any row is starting', async () => {
    const findAll = vi.fn().mockResolvedValueOnce([open, starting]).mockResolvedValue([open]);
    const { wrapper } = setup({ findAll });
    const { result } = renderHook(() => useSessions(), { wrapper });

    await waitFor(() => expect(result.current.data).toHaveLength(1), { timeout: 5_000 });
    expect(findAll.mock.calls.length).toBeGreaterThanOrEqual(2);
  }, 10_000);
});

/**
 * Delete is a close the host answers: the request comes back with the row still
 * `open`, and only a later read sees it resolved. The list drops the row on the
 * click, keeps it out and keeps reading while the close is pending, and puts it
 * back when the close cannot happen — saying why: still deleting, or refused.
 */
describe('a deleted session', () => {
  const live = { id: 'c-1', isProvisioning: false, isResolved: false } as SessionEntity;

  function closing(findAll: ReturnType<typeof vi.fn>) {
    const close = vi.fn().mockResolvedValue(live);
    const { wrapper, queryClient } = setup({ findAll, close });
    const { result } = renderHook(() => ({ list: useSessions(), close: useCloseSession() }), {
      wrapper,
    });
    return { result, close, queryClient };
  }

  it('leaves the list on the click, before the API or the host has answered', async () => {
    const findAll = vi.fn().mockResolvedValue([live]);
    const { wrapper } = setup({ findAll, close: vi.fn(() => new Promise(() => {})) });
    const { result } = renderHook(() => ({ list: useSessions(), close: useCloseSession() }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));

    result.current.close.mutate({ id: 'c-1' });
    await waitFor(() => expect(result.current.list.data).toEqual([]));
    // A read while the host has not resolved it still leaves it out.
    await pause(2_500);
    expect(findAll.mock.calls.length).toBeGreaterThan(1);
    expect(result.current.list.data).toEqual([]);
  }, 10_000);

  /**
   * The API leaves a resolved session out of the list, so its row going is
   * what says the host resolved it, and the session's own detail is read again
   * for a screen that still has it open: no list row writes it any more.
   */
  it('is read again until its host has resolved it, then the reads stop', async () => {
    const findAll = vi
      .fn()
      .mockResolvedValueOnce([live])
      .mockResolvedValueOnce([live])
      .mockResolvedValueOnce([live])
      .mockResolvedValue([]);
    const { result, queryClient } = closing(findAll);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));

    result.current.close.mutate({ id: 'c-1' });
    await waitFor(() => expect(findAll.mock.calls.length).toBeGreaterThanOrEqual(4), {
      timeout: 8_000,
    });
    const reads = findAll.mock.calls.length;
    await pause(2_500);
    expect(findAll).toHaveBeenCalledTimes(reads);
    expect(result.current.list.data).toEqual([]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: sessionsKeys.detail('c-1') });
  }, 15_000);

  it('comes back, and is not watched, when the close is refused', async () => {
    // An API refusal, or a host that was offline and never got the close.
    const findAll = vi.fn().mockResolvedValue([live]);
    const { wrapper } = setup({ findAll, close: vi.fn().mockRejectedValue(new Error('refused')) });
    const { result } = renderHook(() => ({ list: useSessions(), close: useCloseSession() }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));

    result.current.close.mutate({ id: 'c-1' });
    await waitFor(() => expect(result.current.close.isError).toBe(true));
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));
    const reads = findAll.mock.calls.length;
    await pause(2_500);
    expect(findAll).toHaveBeenCalledTimes(reads);
  }, 10_000);

  it('comes back when its host has not resolved it by the end of the watch', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      // A host that refused (unpushed work): the row stays open.
      const findAll = vi.fn().mockResolvedValue([live]);
      const { result } = closing(findAll);
      await waitFor(() => expect(result.current.list.data).toHaveLength(1));

      result.current.close.mutate({ id: 'c-1' });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(result.current.list.data).toEqual([]);
      await vi.advanceTimersByTimeAsync(35_000);
      await waitFor(() => expect(result.current.list.data).toHaveLength(1));
    } finally {
      vi.useRealTimers();
    }
  }, 15_000);

  /**
   * The host never got the close: the API says so, and the row comes back at
   * once, drawn as deleting (the API keeps the close owed and sends it again
   * when the host reconnects). It used to stay hidden for a minute and then
   * come back as if nothing had been asked.
   */
  it('comes back at once, still deleting, when the API answers that its host is offline', async () => {
    const deleting = {
      ...live,
      isClosing: true,
      closeRequest: { requestedAt: new Date(), acceptUnpushedWork: false },
    } as SessionEntity;
    const findAll = vi.fn().mockResolvedValueOnce([live]).mockResolvedValue([deleting]);
    const close = vi.fn().mockResolvedValue({ ...deleting, isHostOffline: true });
    const { wrapper } = setup({ findAll, close });
    const { result } = renderHook(() => ({ list: useSessions(), close: useCloseSession() }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));

    result.current.close.mutate({ id: 'c-1' });
    await waitFor(() => expect(result.current.list.data?.[0]?.isClosing).toBe(true));
    // Nothing to wait for, so nothing polls.
    const reads = findAll.mock.calls.length;
    await pause(2_500);
    expect(findAll).toHaveBeenCalledTimes(reads);
  }, 10_000);

  it('comes back with the refusal as soon as a read shows its host refused the close', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const refused = {
        ...live,
        closeRefusal: { code: 'GIT_003', detail: 'unpushed work' },
      } as SessionEntity;
      const findAll = vi
        .fn()
        .mockResolvedValueOnce([live])
        .mockResolvedValueOnce([live])
        .mockResolvedValue([refused]);
      const { result } = closing(findAll);
      await waitFor(() => expect(result.current.list.data).toHaveLength(1));

      result.current.close.mutate({ id: 'c-1' });
      await waitFor(() => expect(result.current.list.data).toEqual([]));
      // Well inside the watch, not at its end.
      await vi.advanceTimersByTimeAsync(8_000);
      await waitFor(() =>
        expect(result.current.list.data?.[0]?.closeRefusal?.code).toBe('GIT_003'),
      );
    } finally {
      vi.useRealTimers();
    }
  }, 15_000);

  it('is watched by a reader that selects less than the rows', async () => {
    const findAll = vi
      .fn()
      .mockResolvedValueOnce([live])
      .mockResolvedValueOnce([live])
      .mockResolvedValue([]);
    const close = vi.fn().mockResolvedValue(live);
    const { wrapper } = setup({ findAll, close });
    const { result } = renderHook(
      () => ({
        empty: useSessions({ select: (rows) => rows.length === 0 }),
        close: useCloseSession(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.empty.data).toBe(false));

    result.current.close.mutate({ id: 'c-1' });
    await waitFor(() => expect(result.current.empty.data).toBe(true), { timeout: 8_000 });
  }, 15_000);

  it('is watched by the client that asked, not by another', async () => {
    const asked = setup({
      findAll: vi.fn().mockResolvedValue([live]),
      close: vi.fn().mockResolvedValue(live),
    });
    const other = vi.fn().mockResolvedValue([live]);
    const bystander = setup({ findAll: other });
    const mine = renderHook(() => ({ list: useSessions(), close: useCloseSession() }), {
      wrapper: asked.wrapper,
    });
    const theirs = renderHook(() => useSessions(), { wrapper: bystander.wrapper });
    await waitFor(() => expect(mine.result.current.list.data).toHaveLength(1));
    await waitFor(() => expect(theirs.result.current.data).toHaveLength(1));

    mine.result.current.close.mutate({ id: 'c-1' });
    await waitFor(() => expect(mine.result.current.close.isSuccess).toBe(true));
    // The other client reads its list for its own reasons while the watch is
    // live; that read must not start it polling for a close it never asked.
    await bystander.queryClient.refetchQueries();
    const reads = other.mock.calls.length;
    await pause(2_500);
    expect(other).toHaveBeenCalledTimes(reads);
  }, 10_000);

  it('asked again, is watched for a full window from the second ask', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      // A host that is offline: the row never resolves.
      const findAll = vi.fn().mockResolvedValue([live]);
      const { result } = closing(findAll);
      await waitFor(() => expect(result.current.list.data).toHaveLength(1));

      result.current.close.mutate({ id: 'c-1' });
      await vi.advanceTimersByTimeAsync(50_000);
      result.current.close.mutate({ id: 'c-1' });
      // Past the first ask's window, inside the second's: still reading.
      await vi.advanceTimersByTimeAsync(20_000);
      const at70 = findAll.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(findAll.mock.calls.length).toBeGreaterThan(at70);
      // Past the second window: the reads stop.
      await vi.advanceTimersByTimeAsync(40_000);
      const after = findAll.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(findAll).toHaveBeenCalledTimes(after);
    } finally {
      vi.useRealTimers();
    }
  }, 15_000);
});

/**
 * Opening a finished session reads its turn, and the sidebar's dot is the
 * row's `ready-for-review`. It waited on the API's answer and the lists read
 * after it, so the dot outlived the click by a round trip or two.
 */
describe('a session read on open', () => {
  const finished = sessionEntity({ id: 'r-1', state: 'ready-for-review' });

  function reading(acknowledgeReport: ReturnType<typeof vi.fn>) {
    const findAll = vi.fn().mockResolvedValue([finished]);
    const { wrapper } = setup({ findAll, acknowledgeReport });
    const { result } = renderHook(
      () => ({ list: useSessions(), read: useAcknowledgeSessionReport() }),
      { wrapper },
    );
    return { result, findAll };
  }

  it('leaves ready-for-review in the list on the click, before the API answers', async () => {
    const { result } = reading(vi.fn(() => new Promise(() => {})));
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));

    result.current.read.mutate('r-1');
    await waitFor(() => expect(result.current.list.data?.[0]?.state).toBe('idle'));
  });

  it('is ready for review again when the API refuses the read', async () => {
    const { result, findAll } = reading(vi.fn().mockRejectedValue(new Error('refused')));
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));
    const reads = findAll.mock.calls.length;

    result.current.read.mutate('r-1');
    await waitFor(() => expect(findAll.mock.calls.length).toBeGreaterThan(reads));
    await waitFor(() => expect(result.current.list.data?.[0]?.state).toBe('ready-for-review'));
  });

  it('is ready for review again when the API cannot be reached to read it or the list', async () => {
    const { result, findAll } = reading(vi.fn().mockRejectedValue(new Error('offline')));
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));
    findAll.mockRejectedValue(new Error('offline'));

    result.current.read.mutate('r-1');
    await waitFor(() => expect(result.current.read.isError).toBe(true));
    expect(result.current.list.data?.[0]?.state).toBe('ready-for-review');
  });
});

/**
 * Opening a session from the sidebar should not wait on a second read of a row
 * the list already holds: the list writes each row through to its detail.
 */
describe('session detail from the list', () => {
  const listed = { id: 's-1', name: 'from the list', isProvisioning: false } as SessionEntity;
  const read = { id: 's-1', name: 'from the detail', isProvisioning: false } as SessionEntity;
  const consoleDefaults = { defaultOptions: defaultQueryClientOptions(60_000) };

  it('opens on the list row with no read while the list is fresh', async () => {
    const findById = vi.fn().mockResolvedValue(read);
    const { wrapper, suspended } = setup(
      { findAll: vi.fn().mockResolvedValue([listed]), findById },
      consoleDefaults,
    );
    const list = renderHook(() => useSessions(), { wrapper });
    await waitFor(() => expect(list.result.current.isSuccess).toBe(true));

    const { result } = renderHook(() => useSuspenseSession('s-1'), { wrapper: suspended });

    expect(result.current.data).toBe(listed);
    expect(findById).not.toHaveBeenCalled();
  });

  it('opens on a stale list row at once and reads the session behind it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const findById = vi.fn().mockResolvedValue(read);
      const { wrapper, suspended } = setup(
        { findAll: vi.fn().mockResolvedValue([listed]), findById },
        consoleDefaults,
      );
      const list = renderHook(() => useSessions(), { wrapper });
      await waitFor(() => expect(list.result.current.isSuccess).toBe(true));
      vi.setSystemTime(Date.now() + 120_000);

      const { result } = renderHook(() => useSuspenseSession('s-1'), { wrapper: suspended });

      expect(result.current.data).toBe(listed);
      await waitFor(() => expect(result.current.data.name).toBe(read.name));
      expect(findById).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves a detail read after the list was asked for', async () => {
    const { wrapper, queryClient } = setup({
      findAll: vi.fn(async () => {
        // The session's own read lands while the list is still on its way.
        queryClient.setQueryData(sessionsKeys.detail('s-1'), read);
        return [listed];
      }),
    });
    const { result } = renderHook(() => useSessions(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(queryClient.getQueryData(sessionsKeys.detail('s-1'))).toBe(read);
  });
});

/**
 * The row opens when the host has made the session's pane, which is before
 * the clone. A start the console watched stays on its pane until the agent
 * step lands, or the reader is shown a shell in an empty directory.
 */
describe('useSessionOpening', () => {
  const live = { id: 's-1', isLive: true } as SessionEntity;
  const progress = (settled: boolean) => ({ task: null, steps: [], failure: null, settled });

  it('holds a watched start that opened until the agent is running, then lets go', async () => {
    const startProgress = vi
      .fn()
      .mockResolvedValueOnce(progress(false))
      .mockResolvedValue(progress(true));
    const { wrapper, queryClient } = setup({ startProgress });
    // What the start pane left in the cache while the row read `starting`.
    queryClient.setQueryData(sessionsKeys.start('s-1', false), progress(false));

    const { result } = renderHook(() => useSessionOpening(live), { wrapper });

    expect(result.current.opening).toBe(true);
    await waitFor(() => expect(result.current.opening).toBe(false), { timeout: 5_000 });
  }, 10_000);

  it('holds a session this console sent, though its row was open before any pane mounted', async () => {
    // On a warm host the pane is made in milliseconds: the first row the
    // screen reads can already be `open`, with the clone still to run.
    const startProgress = vi.fn().mockResolvedValue(progress(false));
    const create = vi.fn().mockResolvedValue(live);
    const { wrapper } = setup({ startProgress, create });
    const { result: send } = renderHook(() => useCreateSession(), { wrapper });
    await send.current.mutateAsync({
      input: { hostId: 'h-1', agent: 'claude-code', folder: '/srv/app' },
      idempotencyKey: 'k-1',
    });

    const { result } = renderHook(() => useSessionOpening(live), { wrapper });

    expect(result.current.opening).toBe(true);
    await waitFor(() => expect(startProgress).toHaveBeenCalled());
  });

  // What breaks this: the pane opens on nothing, and what was sent comes a
  // read of the log later.
  it('has what was sent before any read of the log answers', async () => {
    const startProgress = vi.fn(() => new Promise(() => {}));
    const create = vi.fn().mockResolvedValue(starting);
    const { wrapper } = setup({ startProgress, create });
    const { result: send } = renderHook(() => useCreateSession(), { wrapper });
    await send.current.mutateAsync({
      input: {
        hostId: 'h-1',
        agent: 'claude-code',
        folder: '/srv/app',
        prompt: 'Fix the empty wallet',
        attachmentIds: ['a-1'],
      },
      idempotencyKey: 'k-1',
    });

    const { result } = renderHook(() => useSessionOpening(starting), { wrapper });

    expect(result.current.opening).toBe(true);
    expect(result.current.progress?.task).toEqual({ text: 'Fix the empty wallet', files: 1 });
  });

  it('reads the log of a session nobody here sent while its row is starting', async () => {
    const startProgress = vi.fn().mockResolvedValue(progress(false));
    const { wrapper } = setup({ startProgress });
    const { result } = renderHook(() => useSessionOpening(starting), { wrapper });
    expect(result.current.opening).toBe(true);
    await waitFor(() => expect(result.current.progress).toBeDefined());
    expect(startProgress).toHaveBeenCalledWith('s-1', { failed: false });
  });

  it('hands on that its log cannot be read, for the pane to say', async () => {
    const startProgress = vi.fn().mockRejectedValue(new Error('no answer'));
    const { wrapper } = setup({ startProgress });
    const { result } = renderHook(() => useSessionOpening(starting), { wrapper });
    await waitFor(() => expect(result.current.read.error).toBeTruthy(), { timeout: 5_000 });
    expect(result.current.opening).toBe(true);
  }, 10_000);

  // What breaks this: Try again blanks what was sent, or brings back the failure.
  it('tries a failed start again on the task it was sent, with nothing of the last attempt', async () => {
    const startProgress = vi.fn(() => new Promise(() => {}));
    const retry = vi.fn().mockResolvedValue(starting);
    const { wrapper, queryClient } = setup({ startProgress, retry });
    const task = { text: 'Fix the empty wallet', files: 0 };
    queryClient.setQueryData(sessionsKeys.start('s-1', true), {
      ...progress(true),
      task,
      failure: { detail: 'no disk', code: null },
    });
    const { result: again } = renderHook(() => useRetrySession(), { wrapper });
    await again.current.mutateAsync('s-1');

    const { result } = renderHook(() => useSessionOpening(starting), { wrapper });
    expect(result.current.progress).toMatchObject({ task, failure: null, settled: false });
    // The attempt's clock starts with the press, not with the session.
    expect(result.current.progress?.retriedAt).toBeInstanceOf(Date);
    expect(queryClient.getQueryData(sessionsKeys.start('s-1', true))).toBeUndefined();
  });

  it('reads no log for a session launched at its vendor', async () => {
    const startProgress = vi.fn().mockResolvedValue(progress(false));
    const { wrapper } = setup({ startProgress });
    const cloud = { id: 's-1', isProvisioning: true, cloud: {} } as SessionEntity;
    const { result } = renderHook(() => useSessionOpening(cloud), { wrapper });
    await pause(100);
    expect(result.current.opening).toBe(false);
    expect(startProgress).not.toHaveBeenCalled();
  });

  it('does not hold a live session that was only renamed or restarted', async () => {
    // A rename answers with the row like a create does; it starts nothing, and
    // holding its terminal behind a start pane would never let go.
    const startProgress = vi.fn().mockResolvedValue(progress(false));
    const rename = vi.fn().mockResolvedValue(live);
    const restart = vi.fn().mockResolvedValue(live);
    const { wrapper } = setup({ startProgress, rename, restart });
    const { result: renamer } = renderHook(() => useRenameSession(), { wrapper });
    await renamer.current.mutateAsync({ id: 's-1', name: 'renamed' });
    const { result: restarter } = renderHook(() => useRestartSession(), { wrapper });
    await restarter.current.mutateAsync('s-1');

    const { result } = renderHook(() => useSessionOpening(live), { wrapper });

    expect(result.current.opening).toBe(false);
  });

  it('opens a session it never watched start without reading its log', async () => {
    const startProgress = vi.fn().mockResolvedValue(progress(false));
    const { wrapper } = setup({ startProgress });

    const { result, rerender } = renderHook(() => useSessionOpening(live), { wrapper });

    expect(result.current.opening).toBe(false);
    // The screen renders again when its row changes; that must not turn a
    // start nobody watched into a watched one.
    rerender();
    expect(result.current.opening).toBe(false);
    await pause(100);
    expect(startProgress).not.toHaveBeenCalled();
  });

  it.each([
    ['a step still running', 'running', true],
    ['no step at all, as a log that was cut', 'pending', false],
  ])('reads the log when asked to, and with %s answers from it', async (_, state, opening) => {
    const steps = [{ id: 'clone', state, durationMs: null, download: false }];
    const startProgress = vi.fn().mockResolvedValue({ ...progress(false), steps });
    const { wrapper } = setup({ startProgress });
    const { result, rerender } = renderHook(({ ask }) => useSessionOpening(live, { ask }), {
      wrapper,
      initialProps: { ask: false },
    });
    rerender({ ask: true });
    await waitFor(() => expect(startProgress).toHaveBeenCalled());
    await pause(50);
    expect(result.current.opening).toBe(opening);
    // Asked again later, or not asked: never held as a start this cache watched.
    rerender({ ask: false });
    expect(result.current.opening).toBe(false);
  });

  it.each([
    ['names no step', () => Promise.resolve({ ...progress(false), steps: [] })],
    ['cannot be read', () => Promise.reject(new Error('down'))],
  ])('does not poll an asked log that %s', async (_, startProgress) => {
    const read = vi.fn(startProgress);
    const { wrapper } = setup({ startProgress: read });
    const { result } = renderHook(() => useSessionOpening(live, { ask: true }), { wrapper });
    await waitFor(() => expect(read).toHaveBeenCalled());
    const calls = read.mock.calls.length;
    await pause(2_500);
    expect(read.mock.calls.length).toBe(calls);
    expect(result.current.opening).toBe(false);
  });

  /**
   * The session screen watches the start log while its start pane reads it,
   * both on the one query. A `session.changed` refetches the detail's prefix,
   * the log with it; when the screen's idle watch had handed the query a
   * `skipToken`, that refetch rejected with "Missing queryFn" (Sentry
   * OPPENHEIMER-WEB-3) instead of reading the log.
   */
  it('lets a refresh of the session read the start log its pane is showing', async () => {
    const startProgress = vi.fn().mockResolvedValue(progress(false));
    const { wrapper, queryClient } = setup({ startProgress });
    const startingRow = { id: 's-1', isLive: false } as SessionEntity;
    watchSessionStart(queryClient, 's-1');
    function StartPane() {
      useSessionStartProgress('s-1', { starting: true, failed: false });
      return null;
    }
    function SessionScreen() {
      useSessionOpening(startingRow);
      return <StartPane />;
    }
    render(<SessionScreen />, { wrapper });
    await waitFor(() => expect(startProgress).toHaveBeenCalledTimes(1));

    await queryClient.invalidateQueries({ queryKey: sessionsKeys.detail('s-1') });

    expect(queryClient.getQueryState(sessionsKeys.start('s-1', false))?.error).toBeNull();
    expect(startProgress).toHaveBeenCalledTimes(2);
  });
});

/**
 * The Terminal tab reads a session's windows once and then trusts the
 * answers to its own opens and closes: each writes the windows the host
 * answered with into the read, so a shell just opened is a tab before any
 * second round trip to the host, and a closed one is gone.
 */
describe("a session's terminal windows", () => {
  const agent = { index: 0, name: 'claude', agent: true };
  const shell = { index: 1, name: 'zsh', agent: false };

  it('lists the windows, and an open adds the one it made to them', async () => {
    const listWindows = vi.fn().mockResolvedValue({ state: 'listed', windows: [agent] });
    const openWindow = vi.fn().mockResolvedValue({ window: shell, windows: [agent, shell] });
    const { wrapper } = setup({ listWindows, openWindow });
    const { result } = renderHook(
      () => ({ read: useSessionWindows('s-1'), open: useOpenSessionWindow() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.read.data?.windows).toEqual([agent]));

    const opened = await result.current.open.mutateAsync({ sessionId: 's-1' });

    expect(opened.window).toEqual(shell);
    await waitFor(() => expect(result.current.read.data?.windows).toEqual([agent, shell]));
    expect(listWindows).toHaveBeenCalledTimes(1);
    expect(openWindow).toHaveBeenCalledWith('s-1', {});
  });

  it('opens a second agent by name, and adds its window to the session’s', async () => {
    const codex = { index: 2, name: 'codex', agent: false };
    const listWindows = vi.fn().mockResolvedValue({ state: 'listed', windows: [agent] });
    const openWindow = vi.fn().mockResolvedValue({ window: codex, windows: [agent, codex] });
    const { wrapper } = setup({ listWindows, openWindow });
    const { result } = renderHook(
      () => ({ read: useSessionWindows('s-1'), open: useOpenSessionWindow() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.read.data?.windows).toEqual([agent]));

    await result.current.open.mutateAsync({
      sessionId: 's-1',
      agent: 'codex',
      model: 'gpt-6.1-terra',
      effort: 'high',
      permission: 'auto',
      prompt: 'Fix the picker',
    });

    expect(openWindow).toHaveBeenCalledWith('s-1', {
      agent: 'codex',
      model: 'gpt-6.1-terra',
      effort: 'high',
      permission: 'auto',
      prompt: 'Fix the picker',
    });
    await waitFor(() => expect(result.current.read.data?.windows).toEqual([agent, codex]));
  });

  it('a close leaves the windows the host answered with', async () => {
    const listWindows = vi.fn().mockResolvedValue({ state: 'listed', windows: [agent, shell] });
    const closeWindow = vi.fn().mockResolvedValue([agent]);
    const { wrapper } = setup({ listWindows, closeWindow });
    const { result } = renderHook(
      () => ({ read: useSessionWindows('s-1'), close: useCloseSessionWindow() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.read.data?.windows).toEqual([agent, shell]));

    await result.current.close.mutateAsync({ sessionId: 's-1', window: 1 });

    await waitFor(() => expect(result.current.read.data?.windows).toEqual([agent]));
    expect(closeWindow).toHaveBeenCalledWith('s-1', 1);
  });

  it('asks nothing until there is a session', () => {
    const listWindows = vi.fn();
    const { wrapper } = setup({ listWindows });
    renderHook(() => useSessionWindows(undefined), { wrapper });
    expect(listWindows).not.toHaveBeenCalled();
  });
});

/**
 * A sidebar group's Hide all is one batch: a few writes in flight at once,
 * and the list read again once at the end. One re-read per row walked every
 * page of the list once per session and spent the API's per-minute
 * allowance; a burst of writes crossed it outright.
 */
describe('useSetSessionsHidden', () => {
  it('keeps at most four writes in flight and reads the list once', async () => {
    let inFlight = 0;
    let most = 0;
    const setHidden = vi.fn(async (id: string, hidden: boolean) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await pause(5);
      inFlight -= 1;
      return sessionEntity({ id, hidden });
    });
    const findAll = vi.fn().mockResolvedValue([]);
    const { wrapper, queryClient } = setup({ setHidden, findAll });
    renderHook(() => useSessions(), { wrapper });
    await waitFor(() => expect(findAll).toHaveBeenCalledTimes(1));
    const { result } = renderHook(() => useSetSessionsHidden(), { wrapper });

    const ids = Array.from({ length: 10 }, (_, index) => `s-${index}`);
    const outcome = await result.current.mutateAsync({ ids, hidden: true });

    expect(setHidden).toHaveBeenCalledTimes(10);
    expect(most).toBe(4);
    expect(outcome.changed.map((session) => session.id).sort()).toEqual([...ids].sort());
    expect(queryClient.getQueryData(sessionsKeys.detail('s-3'))).toMatchObject({ hidden: true });
    await waitFor(() => expect(findAll).toHaveBeenCalledTimes(2));
    await pause(50);
    expect(findAll).toHaveBeenCalledTimes(2);
  });

  it('writes the rest when one is refused, and names the refused one', async () => {
    const refusal = new Error('refused');
    const setHidden = vi.fn(async (id: string, hidden: boolean) => {
      if (id === 's-1') throw refusal;
      return sessionEntity({ id, hidden });
    });
    const { wrapper } = setup({ setHidden, findAll: vi.fn().mockResolvedValue([]) });
    const { result } = renderHook(() => useSetSessionsHidden(), { wrapper });

    const outcome = await result.current.mutateAsync({ ids: ['s-0', 's-1', 's-2'], hidden: true });

    expect(outcome.failed).toEqual(['s-1']);
    expect(outcome.reason).toBe(refusal);
    expect(outcome.changed.map((session) => session.id).sort()).toEqual(['s-0', 's-2']);
  });
});

describe('useSessionsById', () => {
  it('reads a closed session the live list leaves out, by its id', async () => {
    // Regression: Plan's Worked by read the live list, which asks for
    // `resolved=false`, so a bot whose session was closed vanished from its task.
    const closed = { id: 's-closed', isLive: false, isResolved: true } as SessionEntity;
    const findById = vi.fn().mockResolvedValue(closed);
    const { wrapper } = setup({ findById });
    const { result } = renderHook(() => useSessionsById(['s-closed']), { wrapper });
    await waitFor(() => expect(result.current.sessions.get('s-closed')).toBe(closed));
    expect(findById).toHaveBeenCalledWith('s-closed');
    expect(result.current.error).toBeNull();
  });

  it('reports a read that failed, and asks again on refetch', async () => {
    // A failure drawn as "no session" would read as "no bot works this task".
    const failure = new Error('offline');
    const found = { id: 's-1', isLive: true, isResolved: false } as SessionEntity;
    const findById = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(found);
    const { wrapper } = setup({ findById });
    const { result } = renderHook(() => useSessionsById(['s-1']), { wrapper });
    await waitFor(() => expect(result.current.error).toBe(failure));
    expect(result.current.sessions.size).toBe(0);
    result.current.refetch();
    await waitFor(() => expect(result.current.sessions.get('s-1')).toBe(found));
    expect(result.current.error).toBeNull();
  });
});

describe('useSessionAgentMissing', () => {
  const shell = { index: 1, name: 'bash', agent: false };
  const waiting = {
    state: 'listed' as const,
    windows: [
      {
        index: 0,
        name: 'bash',
        agent: true,
        agentMissing: { install: 'install-pi --now' },
      },
      shell,
    ],
  };
  const started = {
    state: 'listed' as const,
    windows: [{ index: 0, name: 'pi', agent: true }, shell],
  };

  // The pane that says how to install the agent gives way to it soon after
  // the install: it reads the host again while the agent is missing, and
  // stops once the agent is there, so a session that never missed one is
  // read once.
  it('reads the host again while the agent is missing, and stops once it is there', async () => {
    const listWindows = vi.fn().mockResolvedValueOnce(waiting).mockResolvedValue(started);
    const { wrapper } = setup({ listWindows });
    const { result } = renderHook(() => useSessionAgentMissing('s-1'), { wrapper });

    await waitFor(() =>
      expect(result.current.data).toEqual({
        install: 'install-pi --now',
        windows: waiting.windows,
      }),
    );
    await waitFor(() => expect(result.current.data).toBeNull(), { timeout: 5_000 });
    await pause(3_500);
    expect(listWindows).toHaveBeenCalledTimes(2);
  }, 15_000);

  // A runner restart or a network blip answers `host_offline` for a moment.
  // The regression: that answer stopped the poll, so the pane never came back
  // with the host and never gave way to the agent once it was installed.
  it('keeps reading through a host that drops off while the agent is missing', async () => {
    const offline = { state: 'host_offline' as const, windows: [] };
    const listWindows = vi
      .fn()
      .mockResolvedValueOnce(waiting)
      .mockResolvedValueOnce(offline)
      .mockResolvedValue(waiting);
    const { wrapper } = setup({ listWindows });
    const { result } = renderHook(() => useSessionAgentMissing('s-1'), { wrapper });

    await waitFor(() => expect(listWindows).toHaveBeenCalledTimes(2), { timeout: 5_000 });
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.data?.install).toBe('install-pi --now'), {
      timeout: 5_000,
    });
  }, 15_000);
});
