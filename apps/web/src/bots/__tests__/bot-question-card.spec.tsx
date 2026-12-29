import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
  answer: vi.fn(),
  error: null as Error | null,
  settled: (_card: unknown, _sent: { id: string; questionId: string }) => {},
  forget: vi.fn(),
  dismiss: vi.fn(),
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useBotPendingQuestion: () => ({ data: state.card, refetch: vi.fn() }),
  useAnswerBotQuestion: (options: { onSuccess: typeof state.settled }) => {
    state.settled = options.onSuccess;
    return { mutate: state.answer, error: state.error, reset: vi.fn() };
  },
  useDismissBotQuestion: () => ({ mutate: state.dismiss, error: null, reset: vi.fn() }),
}));

vi.mock('@oppenheimer/frontend-web', () => ({
  ErrorAlert: () => null,
  forgetQuestionDraft: state.forget,
  // The picker is the kit's, with its own spec; this one is how the card wires it.
  ChatQuestionPicker: ({
    questions,
    card,
    onAnswer,
    onDismiss,
  }: {
    questions: { question: string }[];
    card: { chatId: string; cardId: string };
    onAnswer: (answers: { picks: number[]; other: string | null }[]) => boolean;
    onDismiss: () => void;
  }) => (
    <div data-testid="picker" data-kept={`${card.chatId}/${card.cardId}`}>
      {questions.map((question) => (
        <p key={question.question}>{question.question}</p>
      ))}
      <button type="button" onClick={() => onAnswer([{ picks: [1], other: 'and tag it' }])}>
        answer
      </button>
      <button type="button" onClick={onDismiss}>
        dismiss
      </button>
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  state.card = null;
  state.error = null;
  state.forget.mockReset();
  state.answer.mockReset();
  state.dismiss.mockReset();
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

  // What breaks this: answers forgotten as they are sent, so a send the API
  // refused opens the card empty.
  it('keeps the answers under this bot and card, and forgets them only once they land', () => {
    state.card = { id: 'q-2', questions: [{ question: 'Which repository?' }] };
    const { rerender } = render(<BotQuestionCard botId="bot-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'answer' }));
    state.error = new Error('refused');
    rerender(<BotQuestionCard botId="bot-1" />);
    expect(screen.getByTestId('picker').dataset.kept).toBe('bot-1/q-2');
    expect(state.forget).not.toHaveBeenCalled();
    state.settled(null, { id: 'bot-1', questionId: 'q-2' });
    expect(state.forget).toHaveBeenCalledWith({ chatId: 'bot-1', cardId: 'q-2' });
  });
});
