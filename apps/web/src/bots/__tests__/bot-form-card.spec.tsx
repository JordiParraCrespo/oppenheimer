import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotFormCard } from '../bot-chat-body/bot-form-card/bot-form-card';

/**
 * The card for a form a bot waits on. What breaks this: the request for the
 * waiting form failing and the chat drawing nothing, so the bot waits on a
 * form nobody can see or fill, and no way to ask again; or a form just sent
 * said so for no time at all, or for good.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const state = vi.hoisted(() => ({
  error: null as Error | null,
  refetch: vi.fn(),
  onSent: (_card: { title: string }) => {},
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useBotPendingForm: () => ({
    data: undefined,
    error: state.error,
    isFetching: false,
    refetch: state.refetch,
  }),
  useSubmitBotForm: ({ onSuccess }: { onSuccess: (card: { title: string }) => void }) => {
    state.onSent = onSuccess;
    return { mutate: vi.fn(), error: null, reset: vi.fn() };
  },
  useDismissBotForm: () => ({ mutate: vi.fn(), error: null, reset: vi.fn() }),
}));

vi.mock('@oppenheimer/frontend-web', () => ({
  ErrorAlert: ({ fallback, action }: { fallback: string; action?: React.ReactNode }) => (
    <div role="alert">
      {fallback}
      {action}
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  state.error = null;
  state.refetch.mockReset();
});

describe('BotFormCard', () => {
  it('says the waiting form could not be read, and reads it again on Retry', () => {
    state.error = new Error('offline');
    render(<BotFormCard botId="bot-1" name="Release Bro" />);
    expect(screen.getByRole('alert').textContent).toContain('bots.chat.form.loadFailed');
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(state.refetch).toHaveBeenCalledOnce();
  });

  it('says the form was sent for a moment, then gives way to the chat', () => {
    vi.useFakeTimers();
    const { container } = render(<BotFormCard botId="bot-1" name="Release Bro" />);
    act(() => state.onSent({ title: 'Trip details' }));
    act(() => vi.advanceTimersByTime(1_300));
    expect(screen.getByRole('status').textContent).toContain('Trip details');
    act(() => vi.advanceTimersByTime(200));
    expect(container.innerHTML).toBe('');
    vi.useRealTimers();
  });

  it('draws nothing while no form waits', () => {
    const { container } = render(<BotFormCard botId="bot-1" name="Release Bro" />);
    expect(container.innerHTML).toBe('');
  });
});
