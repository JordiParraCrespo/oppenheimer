import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import type { BotPermissionsEntity } from '../../modules/bots/bot-permissions.entity';
import { botPermissionsEntity } from '../../testing';
import {
  useSetBotToolDecision,
  useSetBotToolGroupDecision,
  useSuspenseBotPermissions,
} from '../bot-permissions.queries';
import { botsKeys } from '../bots.keys';
import { fakeKernel } from './fake-kernel';

/**
 * Every write answers the whole view. What breaks this: two presses in a row
 * sent at once, whose answers land in either order, so the panel ends on the
 * view that misses the last one; or a read that left before a write and
 * lands after it, putting the old choice back.
 */
const view = (text: string): BotPermissionsEntity =>
  botPermissionsEntity([], { rules: [{ id: 'r1', effect: 'ask', text, createdAt: new Date(0) }] });

function setup(repository: object) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(botsKeys.permissions('bot-1'), view('before'));
  const app = fakeKernel({ [TOKENS.BotsRepository]: repository });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
    </QueryClientProvider>
  );
  const { result } = renderHook(
    () => ({
      view: useSuspenseBotPermissions('bot-1').data,
      tool: useSetBotToolDecision(),
      group: useSetBotToolGroupDecision(),
    }),
    { wrapper },
  );
  return { result, queryClient };
}

describe('the writes of a bot’s permissions', () => {
  it('sends the second once the first was answered', async () => {
    let answer: (saved: BotPermissionsEntity) => void = () => {};
    const setToolGroupDecision = vi.fn(
      () =>
        new Promise<BotPermissionsEntity>((resolve) => {
          answer = resolve;
        }),
    );
    const setToolDecision = vi.fn(async () => view('second'));
    const { result } = setup({ setToolGroupDecision, setToolDecision });

    act(() => result.current.group.mutate({ id: 'bot-1', group: 'mail', decision: 'off' }));
    act(() => result.current.tool.mutate({ id: 'bot-1', tool: 'mail_send', decision: 'ask' }));
    await waitFor(() => expect(setToolGroupDecision).toHaveBeenCalledTimes(1));
    expect(setToolDecision).not.toHaveBeenCalled();

    await act(async () => answer(view('first')));
    await waitFor(() => expect(result.current.view).toEqual(view('second')));
  });

  it('keeps what a write answered over a read that left before it', async () => {
    const reads: ((read: BotPermissionsEntity) => void)[] = [];
    const findPermissions = () =>
      new Promise<BotPermissionsEntity>((resolve) => {
        reads.push(resolve);
      });
    const { result, queryClient } = setup({
      findPermissions,
      setToolGroupDecision: async () => view('saved'),
    });
    act(() => {
      void queryClient.invalidateQueries({ queryKey: botsKeys.permissions('bot-1') });
    });
    await act(() =>
      result.current.group.mutateAsync({ id: 'bot-1', group: 'mail', decision: 'off' }),
    );
    await act(async () => reads[0]?.(view('stale')));
    await waitFor(() => expect(result.current.view).toEqual(view('saved')));
  });

  // The answer may have been worked out under the approval level a change has just left.
  it('reads the view again once a write was answered', async () => {
    const findPermissions = vi.fn(async () => view('now'));
    const { result } = setup({ findPermissions, setToolDecision: async () => view('old level') });
    act(() => result.current.tool.mutate({ id: 'bot-1', tool: 'mail_send', decision: 'ask' }));
    await waitFor(() => expect(result.current.view).toEqual(view('now')));
  });

  it('refuses at once with the connection down, rather than wait to send', async () => {
    onlineManager.setOnline(false);
    try {
      const setToolDecision = vi.fn(async () => Promise.reject(new Error('down')));
      const { result } = setup({ setToolDecision });
      act(() => result.current.tool.mutate({ id: 'bot-1', tool: 'mail_send', decision: 'off' }));
      await waitFor(() => expect(result.current.tool.isError).toBe(true));
    } finally {
      onlineManager.setOnline(true);
    }
  });
});
