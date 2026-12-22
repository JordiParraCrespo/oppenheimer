import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { BotEntity, type BotGroupEntity } from '../../modules/bots/bot.entity';
import {
  useBot,
  useBotOptions,
  useBots,
  useBotsById,
  useBotsStoppedShort,
  useDeleteBot,
  useSuspenseBotsAndGroups,
  useUpdateBot,
} from '../bots.queries';
import { fakeKernel } from './fake-kernel';

/**
 * The bots are read a page at a time: the sidebars walk them to a bound and
 * must say when the walk stopped short instead of drawing a part as the whole;
 * a picker asks the API for the names that hold what was typed.
 */

const AT = new Date('2026-10-01T09:00:00Z');
const bot = (id: string, name = id) =>
  new BotEntity(
    id,
    name,
    '',
    'sky',
    null,
    0,
    null,
    'anthropic',
    null,
    null,
    'auto',
    true,
    AT,
    AT,
    AT,
  );
const walkOf = <T,>(items: T[], stoppedShort: Error | null = null) => ({ items, stoppedShort });

function setup(service: Record<string, unknown>) {
  const app = fakeKernel({ [TOKENS.BotsRepository]: service });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  return { wrapper };
}

describe('the bots walk', () => {
  it('lists what it read and says why it stopped short, the groups’ walk included', async () => {
    const short = new Error('Not every bot group could be loaded');
    const { wrapper } = setup({
      findEvery: vi.fn().mockResolvedValue(walkOf([bot('b-1')])),
      findEveryGroup: vi.fn().mockResolvedValue(walkOf<BotGroupEntity>([], short)),
    });
    const { result } = renderHook(
      () => ({
        names: useBots({ select: (rows) => rows.map((row) => row.name) }),
        short: useBotsStoppedShort(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.names.data).toEqual(['b-1']));
    await waitFor(() => expect(result.current.short).toBe(short));
  });

  it('hands the sidebar the rows and why its walk stopped short', async () => {
    const short = new Error('Not every bot could be loaded');
    const { wrapper } = setup({
      findEvery: vi.fn().mockResolvedValue(walkOf([bot('b-1')], short)),
      findEveryGroup: vi.fn().mockResolvedValue(walkOf<BotGroupEntity>([])),
    });
    const { result } = renderHook(() => useSuspenseBotsAndGroups(), { wrapper });

    await waitFor(() => expect(result.current?.bots).toHaveLength(1));
    expect(result.current.stoppedShort).toBe(short);
  });
});

describe('useBotOptions', () => {
  it('asks the API for the first names that hold the settled search, wildcards and all', async () => {
    const findPage = vi.fn().mockResolvedValue({ items: [bot('b-1')], total: 31, next: 2 });
    const { wrapper } = setup({ findPage });
    const { result } = renderHook(() => useBotOptions('50%_😀'), { wrapper });

    await waitFor(() => expect(result.current.data?.total).toBe(31));
    expect(findPage).toHaveBeenCalledWith({ q: '50%_😀', limit: 20 });
  });

  it('asks nothing while the picker is closed, and says a failed read failed', async () => {
    const findPage = vi.fn().mockRejectedValue(new Error('down'));
    const { wrapper } = setup({ findPage });
    const closed = renderHook(() => useBotOptions('', { enabled: false }), { wrapper });
    expect(findPage).not.toHaveBeenCalled();
    closed.unmount();

    const { result } = renderHook(() => useBotOptions(''), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

/**
 * The mention menu and the side-bot picker read their own pages, apart from
 * the sidebar's walk: a regression settled a rename and a delete into the walk
 * alone, and the pickers kept the old name and offered the bot that was gone.
 */
describe('a picker’s bots after a write', () => {
  const pageOf = (items: BotEntity[]) => ({ items, total: items.length, next: null });

  it('reads the new name after a rename', async () => {
    const findPage = vi
      .fn()
      .mockResolvedValueOnce(pageOf([bot('b-1', 'Feynman')]))
      .mockResolvedValue(pageOf([bot('b-1', 'Dirac')]));
    const update = vi.fn().mockResolvedValue(bot('b-1', 'Dirac'));
    const { wrapper } = setup({ findPage, update });
    const { result } = renderHook(() => ({ options: useBotOptions(''), update: useUpdateBot() }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.options.data?.items[0]?.name).toBe('Feynman'));

    await act(() => result.current.update.mutateAsync({ id: 'b-1', input: { name: 'Dirac' } }));

    await waitFor(() => expect(result.current.options.data?.items[0]?.name).toBe('Dirac'));
  });

  it('no longer offers a bot that was deleted', async () => {
    const findPage = vi
      .fn()
      .mockResolvedValueOnce(pageOf([bot('b-1'), bot('b-2')]))
      .mockReturnValue(new Promise(() => {}));
    const remove = vi.fn().mockResolvedValue(undefined);
    const { wrapper } = setup({ findPage, remove });
    const { result } = renderHook(() => ({ options: useBotOptions(''), remove: useDeleteBot() }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.options.data?.items).toHaveLength(2));

    await act(() => result.current.remove.mutateAsync('b-1'));

    await waitFor(() =>
      expect(result.current.options.data?.items.map((row) => row.id)).toEqual(['b-2']),
    );
    expect(result.current.options.data?.total).toBe(1);
  });
});

/**
 * A bot a screen names by id (a side pane, a fact's keeper, an artifact's
 * author) may be past the walk of every bot, which a picker can reach: a
 * regression looked it up in the walk alone and named nothing.
 */
describe('a bot read by id', () => {
  it('names one past the walk as well as one the walk wrote', async () => {
    const findById = vi.fn(async (id: string) => bot(id, `${id} by id`));
    const { wrapper } = setup({
      findEvery: vi.fn().mockResolvedValue(walkOf([bot('b-1', 'Feynman')])),
      findById,
    });
    const walk = renderHook(() => useBots(), { wrapper });
    await waitFor(() => expect(walk.result.current.data).toHaveLength(1));

    const { result } = renderHook(() => useBotsById(['b-1', 'b-far']), { wrapper });
    await waitFor(() => expect(result.current.get('b-far')?.name).toBe('b-far by id'));
    expect(result.current.get('b-1')).toBeDefined();
  });

  it('asks nothing for a deleted bot’s null id', () => {
    const findById = vi.fn();
    const { wrapper } = setup({ findById });
    const { result } = renderHook(() => useBot(null), { wrapper });
    expect(result.current.data).toBeUndefined();
    expect(findById).not.toHaveBeenCalled();
  });
});
