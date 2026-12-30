import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotQuestionCard } from '../bot-chat-body/bot-question-card';

/**
 * A bot's card of questions. What breaks this: a card drawn when nothing
 * waits; answers or a dismissal sent to another card, or through the
 * approval decision (a card of questions is never approved).
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const state = vi.hoisted(() => ({
  card: null as null | { id: string; questions: { question: string }[] },
  answer: vi.fn(async () => ({})),
  dismiss: vi.fn(async () => ({})),
  went: [] as boolean[],
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useBotPendingQuestion: () => ({ data: state.card, refetch: vi.fn() }),
  useAnswerBotQuestion: () => ({ mutateAsync: state.answer, error: null, reset: vi.fn() }),
  useDismissBotQuestion: () => ({ mutateAsync: state.dismiss, error: null, reset: vi.fn() }),
}));

vi.mock('@oppenheimer/frontend-web', () => ({
  ErrorAlert: () => null,
  // The picker is the kit's, with its own spec; this one is how the card wires it.
  ChatQuestionPicker: ({
    questions,
    card,
    onAnswer,
    onDismiss,
  }: {
    questions: { question: string }[];
    card: { chatId: string; cardId: string };
    onAnswer: (answers: { picks: number[]; other: string | null }[]) => Promise<boolean>;
    onDismiss: () => Promise<boolean>;
  }) => (
    <div data-testid="picker" data-kept={`${card.chatId}/${card.cardId}`}>
      {questions.map((question) => (
        <p key={question.question}>{question.question}</p>
      ))}
      <button
        type="button"
        onClick={async () => {
          state.went.push(await onAnswer([{ picks: [1], other: 'and tag it' }]));
        }}
      >
        answer
      </button>
      <button type="button" onClick={() => void onDismiss()}>
        dismiss
      </button>
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  state.card = null;
  state.went = [];
  state.answer.mockReset().mockResolvedValue({});
  state.dismiss.mockReset().mockResolvedValue({});
});

describe('BotQuestionCard', () => {
  it('draws nothing while no card of questions waits', () => {
    const { container } = render(<BotQuestionCard botId="bot-1" />);
    expect(container.innerHTML).toBe('');
  });

  it('sends the answers, or a dismissal, to this card', () => {
    state.card = { id: 'q-2', questions: [{ question: 'Which repository?' }] };
    render(<BotQuestionCard botId="bot-1" />);
    expect(screen.getByText('Which repository?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'answer' }));
    expect(state.answer).toHaveBeenLastCalledWith({
      id: 'bot-1',
      questionId: 'q-2',
      answers: [{ picks: [1], other: 'and tag it' }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'dismiss' }));
    expect(state.dismiss).toHaveBeenLastCalledWith({ id: 'bot-1', questionId: 'q-2' });
  });

  // What breaks this: a send the API refused told to the picker as gone, which
  // then forgets the answers and never takes another press.
  it('keeps the answers under this bot and card, and says whether they landed', async () => {
    state.card = { id: 'q-2', questions: [{ question: 'Which repository?' }] };
    render(<BotQuestionCard botId="bot-1" />);
    expect(screen.getByTestId('picker').dataset.kept).toBe('bot-1/q-2');
    state.answer.mockRejectedValueOnce(new Error('refused'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'answer' })));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'answer' })));
    expect(state.went).toEqual([false, true]);
  });
});
