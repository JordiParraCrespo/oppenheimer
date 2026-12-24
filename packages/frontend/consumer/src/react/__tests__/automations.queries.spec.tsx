import { defaultQueryClientOptions, OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { type Query, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense, useDeferredValue } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import {
  AutomationEntity,
  type AutomationPage,
  type AutomationRunEntity,
  type RunPage,
} from '../../modules/automations/automation.entity';
import { automationEntity, automationRunEntity } from '../../testing';
import { automationsKeys } from '../automations.keys';
import {
  useCreateAutomation,
  useDeleteAutomation,
  useDuplicateAutomation,
  useRunAutomation,
  useSetAutomationPaused,
  useSuspenseAutomation,
  useSuspenseAutomationFeed,
  useSuspenseAutomationPage,
  useSuspenseAutomationRuns,
  useTriggerPreview,
  useUpdateAutomation,
} from '../automations.queries';
import { LIVE_POLL } from '../live-poll';
import { fakeKernel } from './fake-kernel';

/**
 * The automations hooks. What matters: every key lives under
 * `automationsKeys.all`; a list page, a detail and a run page read again only
 * while something is running; nothing is asked for an id or a trigger that is
 * not there yet; a list hands each row to its detail; the sidebar's feed
 * reads its next page on Load more and keeps its rows when that fails; and each write
 * refreshes what it changed, and only that, before the caller's own
 * `onSuccess` runs.
 */

const AT = new Date('2026-10-01T09:00:00Z');

// A real entity: shareEntities compares class instances field by field, and a
// plain literal would pass on the default sharing alone.
const automation = (id: string, isRunning = false) =>
  automationEntity({
    id,
    projectId: 'p-1',
    name: 'Nightly',
    status: isRunning ? 'running' : 'active',
    revision: {
      id: `${id}-r1`,
      number: 1,
      place: 'host',
      hostId: 'h-1',
      agent: 'claude-code',
      model: null,
      permission: 'auto',
      effort: null,
      prompt: 'Audit the dependencies',
      repositories: [],
      createdAt: AT,
    },
    createdAt: AT,
    updatedAt: AT,
  });
const run = (id: string, isLive: boolean) =>
  automationRunEntity({ id, status: isLive ? 'running' : 'completed' });
const page = (...runs: AutomationRunEntity[]): RunPage => ({
  items: runs,
  total: runs.length,
  page: 1,
  limit: 20,
  pages: 1,
  counts: {
    all: runs.length,
    completed: runs.filter((item) => !item.isLive).length,
    failed: 0,
    running: runs.filter((item) => item.isLive).length,
  },
});
/** Page `at` of `pages` of the automations list. */
const listPage = (rows: AutomationEntity[], at = 1, pages = 1) =>
  ({
    items: rows,
    total: pages * rows.length,
    page: at,
    limit: rows.length,
    pages,
    counts: { all: 0, active: 0, paused: 0 },
    facets: { owners: [], sources: [] },
  }) as AutomationPage;

function setup(
  service: Record<string, unknown>,
  // The console's own defaults, for the specs whose rule is its stale window.
  defaultOptions: ConstructorParameters<typeof QueryClient>[0] = {
    defaultOptions: { queries: { retry: false } },
  },
) {
  const app = fakeKernel({ [TOKENS.AutomationsRepository]: service });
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

/** The interval the query would poll at for the data it holds now. */
function pollInterval(queryClient: QueryClient, queryKey: readonly unknown[]) {
  const query = queryClient.getQueryCache().find({ queryKey, exact: true }) as Query;
  const interval = query.observers[0]?.options.refetchInterval;
  return typeof interval === 'function' ? interval(query) : interval;
}

describe('automationsKeys', () => {
  it('puts every read under the root, so one invalidation reaches them all', async () => {
    const keys = [
      automationsKeys.page({}),
      automationsKeys.feed(''),
      automationsKeys.options('nightly'),
      automationsKeys.scheduled(),
      automationsKeys.detail('a-1'),
      automationsKeys.runList({ page: 2 }),
      automationsKeys.history({ timezone: 'UTC' }),
      automationsKeys.preview({
        source: 'github',
        event: 'pr_opened',
        repositories: [7],
        filter: { op: 'any' },
      }),
    ];
    const client = new QueryClient();
    for (const key of keys) {
      expect(key.slice(0, 1)).toEqual(automationsKeys.all);
      client.setQueryData(key, 'cached');
    }

    await client.invalidateQueries({ queryKey: automationsKeys.all });

    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });
});

describe('useSuspenseAutomationPage', () => {
  it('polls while any automation on the page is running, and not once none is', async () => {
    const findPage = vi
      .fn()
      .mockResolvedValue(listPage([automation('a-1'), automation('a-2', true)]));
    const { suspended, queryClient } = setup({ findPage });
    const { result } = renderHook(() => useSuspenseAutomationPage({}), { wrapper: suspended });
    await waitFor(() => expect(result.current?.isSuccess).toBe(true));

    const key = automationsKeys.page({});
    expect(pollInterval(queryClient, key)).toBe(LIVE_POLL.liveRun.interval);

    queryClient.setQueryData(key, listPage([automation('a-1'), automation('a-2')]));
    expect(pollInterval(queryClient, key)).toBe(false);
  });

  it("asks the API for the filter it is given, so the page is the server's", async () => {
    const findPage = vi.fn().mockResolvedValue(listPage([automation('a-1')], 2, 3));
    const { suspended } = setup({ findPage });
    const filter = { status: 'paused', trigger: 'github', q: 'deploy', page: 2 } as const;
    const { result } = renderHook(() => useSuspenseAutomationPage(filter), { wrapper: suspended });
    await waitFor(() => expect(result.current?.isSuccess).toBe(true));

    expect(findPage).toHaveBeenCalledWith(filter);
    expect(result.current.data.page).toBe(2);
  });

  it('opens an automation from the page without asking for it again', async () => {
    const findById = vi.fn();
    const { suspended } = setup(
      {
        findPage: vi.fn().mockResolvedValue(listPage([automation('a-1'), automation('a-2')])),
        findById,
      },
      { defaultOptions: defaultQueryClientOptions(60_000) },
    );
    const { result: list } = renderHook(() => useSuspenseAutomationPage({}), {
      wrapper: suspended,
    });
    await waitFor(() => expect(list.current?.isSuccess).toBe(true));

    const { result: detail } = renderHook(() => useSuspenseAutomation('a-2'), {
      wrapper: suspended,
    });

    expect(detail.current.data).toBe(list.current.data.items[1]);
    expect(findById).not.toHaveBeenCalled();
  });
});

describe('useSuspenseAutomationFeed', () => {
  it('reads the next page on Load more, and stops once the last is read', async () => {
    const findPage = vi
      .fn()
      .mockResolvedValueOnce(listPage([automation('a-1')], 1, 2))
      .mockResolvedValueOnce(listPage([automation('a-2')], 2, 2));
    const { suspended } = setup({ findPage });
    const { result } = renderHook(() => useSuspenseAutomationFeed('night'), {
      wrapper: suspended,
    });
    await waitFor(() => expect(result.current?.rows).toHaveLength(1));
    expect(result.current.hasMore).toBe(true);
    expect(result.current.total).toBe(2);

    act(() => result.current.loadMore());

    await waitFor(() => expect(result.current.rows.map((row) => row.id)).toEqual(['a-1', 'a-2']));
    expect(result.current.hasMore).toBe(false);
    expect(findPage.mock.calls.map(([filter]) => filter)).toEqual([
      { q: 'night', page: 1, limit: 50 },
      { q: 'night', page: 2, limit: 50 },
    ]);
  });

  it('keeps the rows it read when the next page fails, and says so', async () => {
    const failure = new Error('down');
    const findPage = vi
      .fn()
      .mockResolvedValueOnce(listPage([automation('a-1')], 1, 2))
      .mockRejectedValueOnce(failure);
    const { suspended } = setup({ findPage });
    const { result } = renderHook(() => useSuspenseAutomationFeed(''), { wrapper: suspended });
    await waitFor(() => expect(result.current?.rows).toHaveLength(1));

    act(() => result.current.loadMore());

    await waitFor(() => expect(result.current.moreError).toBe(failure));
    expect(result.current.rows.map((row) => row.id)).toEqual(['a-1']);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.error).toBeNull();
  });
});

describe('useSuspenseAutomation', () => {
  it('polls only while the automation is running', async () => {
    const findById = vi.fn().mockResolvedValue(automation('a-1', true));
    const { suspended, queryClient } = setup({ findById });
    const { result } = renderHook(() => useSuspenseAutomation('a-1'), { wrapper: suspended });
    await waitFor(() => expect(result.current?.isSuccess).toBe(true));

    expect(pollInterval(queryClient, automationsKeys.detail('a-1'))).toBe(
      LIVE_POLL.liveRun.interval,
    );

    queryClient.setQueryData(automationsKeys.detail('a-1'), automation('a-1'));
    expect(pollInterval(queryClient, automationsKeys.detail('a-1'))).toBe(false);
  });
});

describe('useSuspenseAutomationRuns', () => {
  it('polls while a run on the page is queued or running', async () => {
    const findRuns = vi.fn().mockResolvedValue(page(run('r-1', false), run('r-2', true)));
    const { wrapper, queryClient } = setup({ findRuns });
    const { result } = renderHook(() => useSuspenseAutomationRuns({ page: 1 }), {
      wrapper: ({ children }) => wrapper({ children: <Suspense>{children}</Suspense> }),
    });
    await waitFor(() => expect(result.current?.isSuccess).toBe(true));

    const key = automationsKeys.runList({ page: 1 });
    expect(pollInterval(queryClient, key)).toBe(LIVE_POLL.liveRun.interval);

    queryClient.setQueryData(key, page(run('r-1', false)));
    expect(pollInterval(queryClient, key)).toBe(false);
  });

  it('keeps the previous page on screen while the next one loads, read through a deferred filter', async () => {
    let answerNext: (value: RunPage) => void = () => {};
    const findRuns = vi
      .fn()
      .mockResolvedValueOnce(page(run('r-1', false)))
      .mockImplementationOnce(
        () =>
          new Promise<RunPage>((resolve) => {
            answerNext = resolve;
          }),
      );
    const { wrapper } = setup({ findRuns });
    // The runs table's shape: the filter is deferred, so the next page renders
    // in the background and the one on screen stays until it answers.
    function Runs({ n }: { n: number }) {
      const settled = useDeferredValue(n);
      const { data } = useSuspenseAutomationRuns({ page: settled });
      return <p>{data.items.map((run) => run.id).join(',')}</p>;
    }
    const { rerender } = render(
      <Suspense fallback={<p>loading</p>}>
        <Runs n={1} />
      </Suspense>,
      { wrapper },
    );
    expect(await screen.findByText('r-1')).toBeTruthy();

    rerender(
      <Suspense fallback={<p>loading</p>}>
        <Runs n={2} />
      </Suspense>,
    );
    await waitFor(() => expect(findRuns).toHaveBeenCalledTimes(2));
    expect(screen.getByText('r-1')).toBeTruthy();
    expect(screen.queryByText('loading')).toBeNull();

    act(() => answerNext(page(run('r-9', false))));
    expect(await screen.findByText('r-9')).toBeTruthy();
  });
});

describe('useTriggerPreview', () => {
  it('asks for nothing while the trigger card is incomplete', () => {
    const previewTrigger = vi.fn();
    const { wrapper } = setup({ previewTrigger });
    const { result } = renderHook(() => useTriggerPreview(undefined), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(previewTrigger).not.toHaveBeenCalled();
  });
});

describe('automation writes', () => {
  /** The reads a write may touch: the source's list row and detail, a run page, a preview. */
  const reads = {
    list: automationsKeys.page({}),
    detail: automationsKeys.detail('a-1'),
    runs: automationsKeys.runList({ page: 1 }),
    preview: automationsKeys.preview(undefined),
  };
  type Read = keyof typeof reads;

  const source = automation('a-1');
  const saved = automation('a-1', true);
  const copy = automation('a-2');

  interface WriteCase {
    name: string;
    service: Record<string, unknown>;
    write: (hooks: ReturnType<typeof useWrites>) => Promise<unknown>;
    stale: Read[];
    /** Where the answer must land, if the answer is an automation. */
    lands?: { detail: string; listRow: boolean };
    /** Whether the source's detail is gone afterwards. */
    removed?: boolean;
  }

  function useWrites() {
    return {
      create: useCreateAutomation(),
      update: useUpdateAutomation(),
      paused: useSetAutomationPaused(),
      duplicate: useDuplicateAutomation(),
      remove: useDeleteAutomation(),
      run: useRunAutomation(),
    };
  }

  const cases: WriteCase[] = [
    {
      name: 'create',
      service: { create: vi.fn().mockResolvedValue(copy) },
      write: ({ create }) =>
        create.mutateAsync({
          projectId: 'p-1',
          repositories: [],
          place: 'host',
          hostId: 'h-1',
          name: 'Nightly',
          triggers: [],
          prompt: 'Audit the dependencies',
          agent: 'claude-code',
        }),
      stale: ['list'],
      lands: { detail: 'a-2', listRow: false },
    },
    {
      name: 'duplicate',
      service: { duplicate: vi.fn().mockResolvedValue(copy) },
      write: ({ duplicate }) => duplicate.mutateAsync('a-1'),
      stale: ['list'],
      lands: { detail: 'a-2', listRow: false },
    },
    {
      name: 'update',
      service: { update: vi.fn().mockResolvedValue(saved) },
      write: ({ update }) => update.mutateAsync({ id: 'a-1', input: { version: 1 } }),
      // Every run row carries the automation's name, and a new name can move
      // the row out of a search.
      stale: ['list', 'runs'],
      lands: { detail: 'a-1', listRow: true },
    },
    {
      name: 'pause',
      service: { pause: vi.fn().mockResolvedValue(saved) },
      write: ({ paused }) => paused.mutateAsync({ id: 'a-1', paused: true }),
      // A paused row leaves the Active filter and moves the pills' counts.
      stale: ['list'],
      lands: { detail: 'a-1', listRow: true },
    },
    {
      name: 'resume',
      service: { resume: vi.fn().mockResolvedValue(saved) },
      write: ({ paused }) => paused.mutateAsync({ id: 'a-1', paused: false }),
      stale: ['list'],
      lands: { detail: 'a-1', listRow: true },
    },
    {
      name: 'run now',
      service: { run: vi.fn().mockResolvedValue({ id: 'r-1' }) },
      write: ({ run }) => run.mutateAsync({ id: 'a-1', idempotencyKey: 'click-1' }),
      stale: ['list', 'detail', 'runs'],
    },
    {
      name: 'delete',
      service: { remove: vi.fn().mockResolvedValue(undefined) },
      write: ({ remove }) => remove.mutateAsync('a-1'),
      stale: ['list', 'runs'],
      removed: true,
    },
  ];

  for (const { name, service, write, stale, lands, removed } of cases) {
    it(`${name} refreshes what it changed, and only that`, async () => {
      const { wrapper, queryClient } = setup(service);
      queryClient.setQueryData(reads.list, listPage([source]));
      queryClient.setQueryData(reads.detail, source);
      queryClient.setQueryData(reads.runs, 'cached');
      queryClient.setQueryData(reads.preview, 'cached');
      const { result } = renderHook(() => useWrites(), { wrapper });

      await act(() => write(result.current));

      const isStale = (read: Read) => queryClient.getQueryState(reads[read])?.isInvalidated;
      expect((Object.keys(reads) as Read[]).filter(isStale)).toEqual(stale);
      if (lands) {
        const answer = lands.listRow ? saved : copy;
        expect(queryClient.getQueryData(automationsKeys.detail(lands.detail))).toBe(answer);
        // The lists are read again, never patched: a saved row can leave a
        // filter, a search or a page, which only the API can tell.
        expect(queryClient.getQueryData<AutomationPage>(reads.list)?.items[0]).toBe(source);
        if (!lands.listRow) expect(queryClient.getQueryData(reads.detail)).toBe(source);
      }
      if (removed) expect(queryClient.getQueryState(reads.detail)).toBeUndefined();
    });
  }

  it("runs the caller's onSuccess after its own refresh", async () => {
    const { wrapper, queryClient } = setup({ pause: vi.fn().mockResolvedValue(saved) });
    queryClient.setQueryData(reads.detail, source);
    const onSuccess = vi.fn(() => queryClient.getQueryData(reads.detail));
    const { result } = renderHook(() => useSetAutomationPaused({ onSuccess }), { wrapper });

    await act(() => result.current.mutateAsync({ id: 'a-1', paused: true }));

    expect(onSuccess.mock.results[0]?.value).toBe(saved);
  });

  // What breaks this: a save refused as out of date, whose editor reopens on the same old copy.
  it('reads the automation again after a refused save, before the caller hears of it', async () => {
    const { wrapper, queryClient } = setup({ update: vi.fn().mockRejectedValue(new Error('409')) });
    queryClient.setQueryData(reads.detail, source);
    const onError = vi.fn(() => queryClient.getQueryState(reads.detail)?.isInvalidated);
    const { result } = renderHook(() => useUpdateAutomation({ onError }), { wrapper });

    await act(() =>
      result.current.mutateAsync({ id: 'a-1', input: { version: 1 } }).catch(() => undefined),
    );

    expect(onError.mock.results[0]?.value).toBe(true);
  });

  it('keeps a pause it settled over a detail read that was already on its way', async () => {
    let answerStale!: (value: AutomationEntity) => void;
    const findById = vi
      .fn()
      .mockResolvedValueOnce(source)
      .mockReturnValueOnce(
        new Promise<AutomationEntity>((resolve) => {
          answerStale = resolve;
        }),
      );
    const { suspended, queryClient } = setup({
      findById,
      pause: vi.fn().mockResolvedValue(saved),
    });
    const { result } = renderHook(
      () => ({ detail: useSuspenseAutomation('a-1'), paused: useSetAutomationPaused() }),
      { wrapper: suspended },
    );
    await waitFor(() => expect(result.current?.detail.isSuccess).toBe(true));
    act(() => void queryClient.refetchQueries({ queryKey: reads.detail }));
    await waitFor(() => expect(findById).toHaveBeenCalledTimes(2));

    await act(() => result.current.paused.mutateAsync({ id: 'a-1', paused: true }));
    await act(async () => answerStale(source));

    await waitFor(() => expect(result.current.detail.data).toBe(saved));
  });
});
