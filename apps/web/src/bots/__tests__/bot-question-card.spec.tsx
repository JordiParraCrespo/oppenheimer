import { accountStorage, activeAccountStore } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotQuestionCard } from '../bot-chat-body/bot-question-card';

/**
 * A bot's card of questions, with the real picker over a fake API. What
 * breaks this: a card drawn when nothing waits; answers or a dismissal sent to
 * another card; what was written lost to a send the API refused, or still kept
 * once it took one; or the next card opening on the answers of the last.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));

const cardOf = (id: string, question: string) => ({
  id,
  questions: [
    {
      header: null,
      question,
      multiSelect: false,
      options: [
        { label: 'acme/web', description: null },
        { label: 'acme/api', description: null },
      ],
    },
  ],
});

let waiting: ReturnType<typeof cardOf> | null;
let findPending: () => Promise<typeof waiting>;
const answerQuestion = vi.fn(async (..._args: unknown[]) => ({}));
const dismissQuestion = vi.fn(async (..._args: unknown[]) => ({}));
const app = kernelResolving((token) =>
  token === 'BotsRepository'
    ? { findPendingQuestion: () => findPending(), answerQuestion, dismissQuestion }
    : { capture: () => undefined, findAll: async () => [] },
);

const kept = (botId: string) => accountStorage.getItem(`oppenheimer.question-draft.${botId}`);
const open = (botId: string) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <OppenheimerProvider app={app}>
        <BotQuestionCard botId={botId} />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
const field = () => screen.getByRole<HTMLTextAreaElement>('textbox');
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name: `common.chat.question.${name}` }));
  });
const write = (value: string) => fireEvent.change(field(), { target: { value } });

beforeEach(() => {
  activeAccountStore.setState({ accountId: 'account-1' });
  waiting = cardOf('q-1', 'Which repository?');
  findPending = async () => waiting;
});
afterEach(() => {
  cleanup();
  answerQuestion.mockReset().mockResolvedValue({});
  dismissQuestion.mockReset().mockResolvedValue({});
});

describe('BotQuestionCard', () => {
  it('draws nothing while no card of questions waits', async () => {
    waiting = null;
    const { container } = open('bot-1');
    await act(async () => {});
    expect(container.innerHTML).toBe('');
  });

  it('says so when the questions could not be read, and reads them again when asked', async () => {
    findPending = () => Promise.reject(new Error('offline'));
    open('bot-0');
    await screen.findByRole('alert');
    findPending = async () => waiting;
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(await screen.findByText('Which repository?')).toBeTruthy();
  });

  it('keeps a refused answer beside its error, and forgets it once the API takes it', async () => {
    open('bot-2');
    await screen.findByText('Which repository?');
    write('both, and tag them');
    answerQuestion.mockRejectedValueOnce(new Error('refused'));
    await press('submit');
    await screen.findByRole('alert');
    expect(field().value).toBe('both, and tag them');
    expect(kept('bot-2')).toContain('both, and tag them');

    await press('submit');
    expect(answerQuestion).toHaveBeenLastCalledWith('bot-2', 'q-1', [
      { picks: [], other: 'both, and tag them' },
    ]);
    await waitFor(() => expect(kept('bot-2')).toBeNull());
  });

  // What breaks this: a card taken away, answers and all, by a read that failed.
  it('stays, with its words, when it can neither be answered nor read again', async () => {
    open('bot-5');
    await screen.findByText('Which repository?');
    write('both');
    answerQuestion.mockRejectedValueOnce(new Error('offline'));
    findPending = () => Promise.reject(new Error('offline'));
    await press('submit');
    await screen.findByRole('alert');
    expect(field().value).toBe('both');
  });

  it('keeps the answers when the API refuses the dismissal', async () => {
    open('bot-3');
    await screen.findByText('Which repository?');
    write('both');
    dismissQuestion.mockRejectedValueOnce(new Error('refused'));
    await press('dismiss');
    expect(dismissQuestion).toHaveBeenLastCalledWith('bot-3', 'q-1');
    await screen.findByRole('alert');
    expect(field().value).toBe('both');
    expect(kept('bot-3')).toContain('both');
  });

  it('opens the next card blank and ready to answer', async () => {
    open('bot-4');
    await screen.findByText('Which repository?');
    write('both');
    waiting = cardOf('q-2', 'Which branch?');
    await press('submit');
    await screen.findByText('Which branch?');
    expect(field().value).toBe('');
    expect(field().disabled).toBe(false);
  });
});
