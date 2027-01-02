import type { BotFormCardEntity } from '@oppenheimer/frontend-consumer';
import { AppError } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { botFormSpecSchema } from '@oppenheimer/shared/schemas/bot';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotFormCard } from '../bot-chat-body/bot-form-card/bot-form-card';

/**
 * The card for a form a bot waits on, over a fake API. What breaks this: the
 * request for the waiting form failing and the chat drawing nothing, so the
 * bot waits on a form nobody can see or fill, and no way to ask again; what
 * was typed sent to another form, or lost when the send is refused; a decline
 * refused in the words of a send; or a form just sent said so for no time at
 * all, or for good.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const SPEC = botFormSpecSchema.parse({
  title: 'Trip details',
  fields: [{ id: 'city', kind: 'text', label: 'City', required: true }],
});
const formOf = (status: 'pending' | 'submitted'): BotFormCardEntity => ({
  id: 'f-1',
  turnId: 't-1',
  spec: SPEC,
  status,
  createdAt: new Date(0),
  title: SPEC.title,
});
/** The API answered, and said no. */
const REFUSED = new AppError({ code: '', message: 'refused' }, { status: 500 });

const api = {
  findPendingForm: vi.fn<() => Promise<BotFormCardEntity | null>>(),
  submitForm: vi.fn<(...sent: unknown[]) => Promise<BotFormCardEntity>>(),
  dismissForm: vi.fn<(...sent: unknown[]) => Promise<BotFormCardEntity>>(),
};
const app = kernelResolving((token) =>
  token === 'BotsRepository' ? api : { capture: () => undefined, findAll: async () => [] },
);

beforeEach(() => {
  api.findPendingForm.mockReset().mockResolvedValue(formOf('pending'));
  api.submitForm.mockReset().mockResolvedValue(formOf('submitted'));
  api.dismissForm.mockReset().mockResolvedValue(formOf('submitted'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <OppenheimerProvider app={app}>
        <BotFormCard botId="bot-1" name="Release Bro" />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
}
const city = () => screen.findByLabelText<HTMLInputElement>(/^City/);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('BotFormCard', () => {
  it('says the waiting form could not be read, and reads it again on Retry', async () => {
    api.findPendingForm.mockRejectedValueOnce(REFUSED);
    open();
    expect((await screen.findByRole('alert')).textContent).toContain('bots.chat.form.loadFailed');
    press('common.retry');
    expect(await city()).toBeTruthy();
  });

  it('sends what was typed to the form that waits, and says so for a moment', async () => {
    const { container } = open();
    fireEvent.change(await city(), { target: { value: 'Lugo' } });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.findPendingForm.mockResolvedValue(null);
    press('bots.chat.form.submit');
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Trip details'));
    expect(api.submitForm.mock.calls).toEqual([['bot-1', 'f-1', { city: 'Lugo' }]]);
    await act(() => vi.advanceTimersByTimeAsync(1_600));
    expect(container.innerHTML).toBe('');
  });

  it('keeps what was typed when the send is refused, and says so', async () => {
    api.submitForm.mockRejectedValue(REFUSED);
    open();
    fireEvent.change(await city(), { target: { value: 'Lugo' } });
    press('bots.chat.form.submit');
    expect((await screen.findByRole('alert')).textContent).toContain('bots.chat.form.failed');
    expect((await city()).value).toBe('Lugo');
  });

  // A send refused before it is over: its failure must not stand for the decline's.
  it('declines the form that waits, and says so in its own words when refused', async () => {
    api.submitForm.mockRejectedValue(REFUSED);
    api.dismissForm.mockRejectedValue(REFUSED);
    open();
    fireEvent.change(await city(), { target: { value: 'Lugo' } });
    press('bots.chat.form.submit');
    await screen.findByText('bots.chat.form.failed');
    press('bots.chat.form.dismiss');
    await screen.findByText('bots.chat.form.dismissFailed');
    expect(screen.queryByText('bots.chat.form.failed')).toBeNull();
    expect(api.dismissForm.mock.calls).toEqual([['bot-1', 'f-1']]);
    expect(api.submitForm).toHaveBeenCalledOnce();
  });

  it('drops a refused decline once the form is sent after all', async () => {
    api.dismissForm.mockRejectedValue(REFUSED);
    api.submitForm.mockReturnValue(new Promise(() => {}));
    open();
    fireEvent.change(await city(), { target: { value: 'Lugo' } });
    press('bots.chat.form.dismiss');
    await screen.findByText('bots.chat.form.dismissFailed');
    press('bots.chat.form.submit');
    await waitFor(() => expect(screen.queryByText('bots.chat.form.dismissFailed')).toBeNull());
  });

  // What breaks this: a slow send that reads as nothing pressed, or a decline sent over it.
  it.each([
    ['submitForm', 'bots.chat.form.submit', 'bots.chat.form.sending', 'bots.chat.form.dismiss'],
    ['dismissForm', 'bots.chat.form.dismiss', 'bots.chat.form.dismissing', 'bots.chat.form.submit'],
  ] as const)('holds the form while %s is on its way', async (call, pressed, says, other) => {
    api[call].mockReturnValue(new Promise(() => {}));
    open();
    const input = await city();
    fireEvent.change(input, { target: { value: 'Lugo' } });
    const button = screen.getByRole('button', { name: pressed });
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    expect(button.textContent).toContain(says);
    expect(screen.getByRole('button', { name: other }).hasAttribute('disabled')).toBe(true);
    expect(input.disabled).toBe(true);
  });

  it('draws nothing while no form waits', async () => {
    api.findPendingForm.mockResolvedValue(null);
    const { container } = open();
    await waitFor(() => expect(api.findPendingForm).toHaveBeenCalled());
    await act(async () => {});
    expect(container.innerHTML).toBe('');
  });
});
