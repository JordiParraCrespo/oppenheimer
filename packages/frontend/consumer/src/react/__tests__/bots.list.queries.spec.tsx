import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import type { BotEntity, BotGroupEntity } from '../../modules/bots/bot.entity';
import {
  useBotOptions,
  useBots,
  useBotsStoppedShort,
  useSuspenseBotsAndGroups,
} from '../bots.queries';
import { fakeKernel } from './fake-kernel';

/**
 * The bots are read a page at a time: the sidebars walk them to a bound and
 * must say when the walk stopped short instead of drawing a part as the whole;
 * a picker asks the API for the names that hold what was typed.
 */

const bot = (id: string, name = id) => ({ id, name, sections: [] }) as unknown as BotEntity;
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
