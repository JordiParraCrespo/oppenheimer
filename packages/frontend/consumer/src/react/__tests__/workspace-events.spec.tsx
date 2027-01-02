import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import type { WorkspaceEvent } from '@oppenheimer/shared/workspace-events';
import { type Query, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONSUMER_CONFIG } from '../../config';
import { TOKENS } from '../../di/tokens';
import type { WorkspaceStreamStatus } from '../../modules/organizations';
import type { SessionEntity } from '../../modules/sessions/session.entity';
import { automationsKeys } from '../automations.keys';
import { botsKeys } from '../bots.keys';
import { hostsKeys } from '../hosts.keys';
import { useHostPresence } from '../hosts.queries';
import { inboxKeys } from '../inbox.keys';
import { LIVE_POLL, usePollWhile } from '../live-poll';
import { mailKeys } from '../mail.keys';
import { projectsKeys } from '../projects.keys';
import { sessionsKeys } from '../sessions.keys';
import { useSessionStartProgress, useSessions, useSuspenseSession } from '../sessions.queries';
import { tasksKeys } from '../tasks.keys';
import { whatsappKeys } from '../whatsapp.keys';
import { useWorkspaceEvents } from '../workspace-events';
import { fakeKernel } from './fake-kernel';

const flag = vi.hoisted(() => ({ on: true }));
vi.mock('@oppenheimer/frontend-core/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-core/react')>()),
  useFeatureFlag: () => flag.on,
}));

/** A stream the spec drives by hand: what the API would send, when it would. */
function fakeStream() {
  let status: (status: WorkspaceStreamStatus) => void = () => {};
  let event: (event: WorkspaceEvent) => void = () => {};
  const stream = {
    onStatus: (listener: typeof status) => {
      status = listener;
      listener('down');
      return () => {};
    },
    onEvent: (listener: typeof event) => {
      event = listener;
      return () => {};
    },
    dispose: vi.fn(),
  };
  return {
    stream,
    status: (next: WorkspaceStreamStatus) => act(() => status(next)),
    send: (next: WorkspaceEvent) => act(() => event(next)),
  };
}

function setup(sessions: Record<string, unknown> = {}, hosts: Record<string, unknown> = {}) {
  const fake = fakeStream();
  const openEvents = vi.fn(() => fake.stream);
  const app = fakeKernel({
    [TOKENS.OrganizationsService]: { openEvents },
    [TOKENS.SessionsService]: sessions,
    [TOKENS.HostsRepository]: hosts,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidated: unknown[][] = [];
  vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(async (filters) => {
    invalidated.push([...(filters?.queryKey ?? [])]);
  });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  return { ...fake, openEvents, wrapper, invalidated, queryClient };
}

/** The interval the query would poll at for the data it holds now. */
function pollInterval(queryClient: QueryClient, queryKey: readonly unknown[]) {
  const query = queryClient.getQueryCache().find({ queryKey, exact: true }) as Query;
  const interval = query.observers[0]?.options.refetchInterval;
  return typeof interval === 'function' ? interval(query) : interval;
}

afterEach(() => {
  flag.on = true;
  vi.useRealTimers();
});

/** Lets the stream's refetch gap pass, so the next event refetches at once. */
const quiet = () => act(() => vi.advanceTimersByTime(CONSUMER_CONFIG.workspaceEvents.refetchGapMs));

describe('useWorkspaceEvents', () => {
  it('opens nothing while the flag is off or there is no workspace', () => {
    flag.on = false;
    const off = setup();
    renderHook(() => useWorkspaceEvents('org-1'), { wrapper: off.wrapper });
    expect(off.openEvents).not.toHaveBeenCalled();

    flag.on = true;
    const none = setup();
    renderHook(() => useWorkspaceEvents(undefined), { wrapper: none.wrapper });
    expect(none.openEvents).not.toHaveBeenCalled();
  });

  it('refetches the reads an event names, and never mints a pairing token', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const { status, send, wrapper, invalidated } = setup();
    renderHook(() => useWorkspaceEvents('org-1'), { wrapper });
    await status('live');
    invalidated.length = 0;

    await send({ type: 'session.changed', id: 's-1' });
    expect(invalidated).toEqual([
      sessionsKeys.detail('s-1'),
      sessionsKeys.lists(),
      hostsKeys.lists(),
    ]);

    quiet();
    invalidated.length = 0;
    await send({ type: 'pairing.spent', id: 'p-1', hostId: 'h-1' });
    expect(invalidated).toEqual([hostsKeys.pairingLists(), hostsKeys.lists()]);
    expect(invalidated).not.toContainEqual(hostsKeys.pairings());

    quiet();
    invalidated.length = 0;
    await send({ type: 'automationRun.changed', id: 'r-1', automationId: 'a-1' });
    expect(invalidated).toEqual([
      automationsKeys.lists(),
      automationsKeys.runs(),
      automationsKeys.detail('a-1'),
    ]);

    quiet();
    invalidated.length = 0;
    await send({ type: 'botApproval.changed', id: 'ap-1', botId: 'b-1' });
    expect(invalidated).toEqual([
      botsKeys.pendingApprovals(),
      botsKeys.activity(),
      botsKeys.approvals('b-1'),
      botsKeys.permissions('b-1'),
    ]);
    expect(botsKeys.pendingApprovals()).toEqual(['bots', 'approvals', 'pending']);

    quiet();
    invalidated.length = 0;
    await send({ type: 'botNotice.changed', id: 'n-1', botId: 'b-1' });
    expect(invalidated).toEqual([botsKeys.workspaceNotices()]);

    // A turn queued or ended, by any channel: the sidebar's working bots.
    quiet();
    invalidated.length = 0;
    await send({ type: 'botTurn.changed', id: 't-1', botId: 'b-1' });
    expect(invalidated).toEqual([botsKeys.activity(), botsKeys.lists(), botsKeys.providerList()]);

    quiet();
    invalidated.length = 0;
    await send({ type: 'inboxMark.changed', itemKey: 'approval:ap-1' });
    expect(invalidated).toEqual([inboxKeys.marks()]);

    // A report posted while the Inbox is open, or answered in another tab.
    quiet();
    invalidated.length = 0;
    await send({ type: 'inboxReport.changed', id: 'rep-1' });
    expect(invalidated).toEqual([inboxKeys.reports()]);

    // A number or a Gmail account that dropped, or came back, on any screen.
    quiet();
    invalidated.length = 0;
    await send({ type: 'whatsappAccount.changed', id: 'wa-1' });
    expect(invalidated).toEqual([whatsappKeys.accounts()]);

    quiet();
    invalidated.length = 0;
    await send({ type: 'gmailConnection.changed', id: 'gm-1' });
    expect(invalidated).toEqual([mailKeys.connections()]);

    // A project a bot made from chat reaches the sidebar without a reload.
    quiet();
    invalidated.length = 0;
    await send({ type: 'project.changed', id: 'pr-1' });
    expect(invalidated).toEqual([projectsKeys.lists(), projectsKeys.detail('pr-1')]);
  });

  /**
   * A working agent reports each state and each rewording of its status, and
   * every report names the session list and the host list. Refetching on each
   * sent a list read per event from every tab, and past the API's per-route
   * limit the sidebar said "You're sending requests too quickly".
   */
  it('refetches a read at most once per gap however many events name it, and never drops the last', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const { status, send, wrapper, invalidated } = setup();
    const { unmount } = renderHook(() => useWorkspaceEvents('org-1'), { wrapper });
    await status('live');
    invalidated.length = 0;
    const lists = () => invalidated.filter((key) => key.join() === sessionsKeys.lists().join());

    // The first after a quiet spell lands at once.
    await send({ type: 'session.changed', id: 's-1' });
    expect(lists()).toHaveLength(1);

    // A burst inside the gap waits for its end, and is one refetch there.
    for (let i = 0; i < 20; i++) await send({ type: 'session.changed', id: `s-${i % 3}` });
    expect(lists()).toHaveLength(1);
    await quiet();
    expect(lists()).toHaveLength(2);
    // Each session's own read is paced on its own key, not on its neighbours'.
    expect(invalidated).toContainEqual(sessionsKeys.detail('s-2'));

    // The trailing refetch opened a new gap, so this event is owed one at its
    // end. Unmounting before it cancels the gap's timers, and the refetch with them.
    await send({ type: 'session.changed', id: 's-1' });
    expect(lists()).toHaveLength(2);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    await quiet();
    expect(lists()).toHaveLength(2);
  });

  /**
   * Once per gap, the first connect included: the polls stand down on `ready`,
   * so a change that landed between a screen's read and the subscription would
   * otherwise never be read. A drop refetches nothing; the polls are back.
   */
  it('catches up once each time it comes up, the first connect included, and not on the drop', async () => {
    const { status, wrapper, invalidated } = setup();
    renderHook(() => useWorkspaceEvents('org-1'), { wrapper });

    await status('live');
    expect(invalidated).toContainEqual(sessionsKeys.lists());
    expect(invalidated).toContainEqual(sessionsKeys.details());
    expect(invalidated).toContainEqual(automationsKeys.details());
    const once = invalidated.length;

    await status('down');
    expect(invalidated).toHaveLength(once);

    await status('live');
    expect(invalidated).toHaveLength(once * 2);
  });

  /**
   * The refresh table at work: a read whose every change is an event stands
   * its poll down while the stream is live and polls again the moment it
   * drops. Start steps raise `session.changed`, so the start log is one.
   */
  it.each([
    {
      read: 'the session list',
      queryKey: sessionsKeys.list(),
      interval: LIVE_POLL.sessionStarting.interval,
      use: () => useSessions(),
    },
    {
      read: 'a session',
      queryKey: sessionsKeys.detail('s-1'),
      interval: LIVE_POLL.sessionOpening.openingInterval,
      use: () => useSuspenseSession('s-1'),
    },
    {
      read: "a session's start log",
      queryKey: sessionsKeys.start('s-1', false),
      interval: LIVE_POLL.sessionOpening.openingInterval,
      use: () => useSessionStartProgress('s-1', { starting: true, failed: false }),
    },
  ])(
    'stands the poll on $read down while live, and gives it back on a drop',
    async ({ queryKey, interval, use }) => {
      const starting = { id: 's-1', isProvisioning: true } as SessionEntity;
      const { status, wrapper, queryClient } = setup({
        findAll: vi.fn().mockResolvedValue([starting]),
        findById: vi.fn().mockResolvedValue(starting),
        startProgress: vi.fn().mockResolvedValue({ steps: [], settled: false }),
      });
      const { result } = renderHook(
        () => {
          useWorkspaceEvents('org-1');
          return use();
        },
        // The session's read suspends until it answers.
        { wrapper: ({ children }) => wrapper({ children: <Suspense>{children}</Suspense> }) },
      );
      await waitFor(() => expect(result.current?.isSuccess).toBe(true));
      expect(pollInterval(queryClient, queryKey)).toBe(interval);

      await status('live');
      await waitFor(() => expect(pollInterval(queryClient, queryKey)).toBe(false));

      await status('down');
      await waitFor(() => expect(pollInterval(queryClient, queryKey)).toBe(interval));
    },
  );

  it('keeps polling presence while live: the stream does not carry a heartbeat', async () => {
    const { status, wrapper, queryClient } = setup({}, { findAll: vi.fn().mockResolvedValue([]) });
    const { result } = renderHook(
      () => {
        useWorkspaceEvents('org-1');
        return useHostPresence();
      },
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    await status('live');
    expect(pollInterval(queryClient, hostsKeys.list())).toBe(LIVE_POLL.hostPresence.interval);
  });

  /**
   * Standing down is opt-in twice over: the poll's kind says the stream may
   * cover it, and the stream announces every change to its read. A new kind,
   * or a new read beside one the stream refreshes, keeps polling.
   */
  it('keeps a poll whose kind has not opted in, even on a read the stream announces in full', async () => {
    const { status, wrapper } = setup();
    const { result } = renderHook(
      () => {
        useWorkspaceEvents('org-1');
        return usePollWhile('liveRun', sessionsKeys.list(), true);
      },
      { wrapper },
    );
    await status('live');
    expect(result.current.refetchInterval).toBe(LIVE_POLL.liveRun.interval);
  });

  it('keeps the poll on a read the stream refreshes only part of its feature', async () => {
    const { status, wrapper } = setup();
    // `task.changed` refreshes the task reads and the milestones, nothing else of tasks.
    const other = [...tasksKeys.all, 'placed', 't-1'];
    const { result } = renderHook(
      () => {
        useWorkspaceEvents('org-1');
        return {
          other: usePollWhile('sessionStarting', other, true),
          list: usePollWhile('sessionStarting', tasksKeys.walk({ awaitingTriage: true }), true),
        };
      },
      { wrapper },
    );
    await status('live');
    await waitFor(() => expect(result.current.list.refetchInterval).toBe(false));
    expect(result.current.other.refetchInterval).toBe(LIVE_POLL.sessionStarting.interval);
  });

  it('follows the workspace: another closes the stream and opens its own, none only closes it', () => {
    const { stream, openEvents, wrapper } = setup();
    const { rerender } = renderHook(({ id }) => useWorkspaceEvents(id), {
      wrapper,
      initialProps: { id: 'org-1' as string | undefined },
    });
    rerender({ id: 'org-1' });
    expect(openEvents).toHaveBeenCalledTimes(1);

    rerender({ id: 'org-2' });
    expect(stream.dispose).toHaveBeenCalledTimes(1);
    expect(openEvents).toHaveBeenCalledTimes(2);

    rerender({ id: undefined });
    expect(stream.dispose).toHaveBeenCalledTimes(2);
    expect(openEvents).toHaveBeenCalledTimes(2);
  });

  it('closes the stream on unmount', () => {
    const { stream, wrapper } = setup();
    const { unmount } = renderHook(() => useWorkspaceEvents('org-1'), { wrapper });
    unmount();
    expect(stream.dispose).toHaveBeenCalled();
  });
});
