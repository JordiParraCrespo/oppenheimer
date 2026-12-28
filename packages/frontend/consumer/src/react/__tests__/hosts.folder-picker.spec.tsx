import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { useHostFolderPicker } from '../hosts.folder-picker';
import { fakeKernel } from './fake-kernel';

/** Each search walks the host's disk, so it is asked once typing pauses, not once a keystroke. */

const PAUSE = 250;

function setup() {
  const never = () => new Promise<never>(() => {});
  const searchFolders = vi.fn((_hostId: string, _text: string) => never());
  const app = fakeKernel({
    [TOKENS.HostsRepository]: { findAll: never, findFolders: never, searchFolders },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
    </QueryClientProvider>
  );
  const hook = renderHook(
    () => useHostFolderPicker('host-1', { start: '~/', rememberedHome: '/home/me' }),
    { wrapper },
  );
  return {
    ...hook,
    asked: () => searchFolders.mock.calls.map(([, text]) => text),
    type: (text: string) => act(() => hook.result.current.setInput(text)),
    /** Drops what was read, so a search shows as a request. */
    forget: () => queryClient.removeQueries({ type: 'inactive' }),
    wait: (ms: number) => act(() => vi.advanceTimersByTime(ms)),
  };
}

describe('the folder search', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks the host for the last name typed, once typing pauses', () => {
    const { type, wait, asked } = setup();
    type('at');
    wait(PAUSE - 1);
    type('atlas');
    wait(PAUSE - 1);
    expect(asked()).toEqual([]);

    wait(1);
    expect(asked()).toEqual(['atlas']);
  });

  // A name cleared settles as well: held on to, the same name typed again
  // would read as already settled and be searched on its first keystroke.
  it('waits out the pause again for a name typed, cleared and typed again', () => {
    const { type, wait, asked, forget } = setup();
    type('atlas');
    wait(PAUSE);
    expect(asked()).toEqual(['atlas']);
    type('');
    wait(PAUSE);
    forget();

    type('atlas');
    wait(PAUSE - 1);
    expect(asked()).toEqual(['atlas']);
    wait(1);
    expect(asked()).toEqual(['atlas', 'atlas']);
  });
});
