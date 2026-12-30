// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepQuestionDraft, questionDrafts } from '../lib/question-draft';
import { ChatQuestionPicker } from './chat-question-picker';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const card = { chatId: 'chat-1', cardId: 'card-1' };
const asks = (question: string) => ({
  header: null,
  question,
  multiSelect: false,
  options: [
    { label: 'Yes', description: null },
    { label: 'No', description: null },
  ],
});
const field = () => screen.getByRole<HTMLTextAreaElement>('textbox');
const submit = () => screen.getByRole<HTMLButtonElement>('button', { name: /submit|sending/ });

afterEach(() => {
  cleanup();
  questionDrafts.write('chat-1', '');
});

describe('ChatQuestionPicker', () => {
  // What breaks this: a refused send that empties the card, or that leaves its
  // button taking two presses for one answer.
  it('keeps a refused answer to send again, once per press, and forgets it when it goes', async () => {
    const answers: ((went: boolean) => void)[] = [];
    const onAnswer = vi.fn(() => new Promise<boolean>((resolve) => answers.push(resolve)));
    render(
      <ChatQuestionPicker
        card={card}
        questions={[asks('Ship it?')]}
        onAnswer={onAnswer}
        onDismiss={() => true}
      />,
    );
    fireEvent.change(field(), { target: { value: 'later' } });
    fireEvent.click(submit());
    await act(async () => answers[0]?.(false));
    expect(field().value).toBe('later');

    fireEvent.click(submit());
    fireEvent.click(submit());
    expect(onAnswer).toHaveBeenCalledTimes(2);
    await act(async () => answers[1]?.(true));
    expect(questionDrafts.read('chat-1')).toBe('');
    // Still what was sent, until the card leaves.
    expect(field().value).toBe('later');
  });

  // What breaks this: a card that arrives while the person writes a message
  // taking the focus, so the next letter of it is sent as the answer.
  it('leaves the focus with a message being written, and takes it from an empty field', () => {
    const picker = (
      <ChatQuestionPicker
        questions={[asks('Ship it?')]}
        onAnswer={() => true}
        onDismiss={() => true}
      />
    );
    const composer = document.createElement('textarea');
    document.body.append(composer);
    composer.value = 'please ';
    composer.focus();
    render(picker);
    expect(document.activeElement).toBe(composer);
    cleanup();
    composer.value = '';
    composer.focus();
    render(picker);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Yes/ }));
    composer.remove();
  });

  it.each([
    ['a server refused', () => Promise.resolve(false)],
    ['was only typed towards a terminal', () => true],
  ])('keeps the answers when a dismissal %s', async (_what, onDismiss) => {
    render(
      <ChatQuestionPicker
        card={card}
        questions={[asks('Ship it?')]}
        onAnswer={() => true}
        onDismiss={onDismiss}
      />,
    );
    fireEvent.change(field(), { target: { value: 'a long answer' } });
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'common.chat.question.dismiss' })),
    );
    expect(field().value).toBe('a long answer');
  });

  // What breaks this: the card taking the focus from a message being written
  // here because another tab of the browser moved its questions on.
  it('leaves the focus in another field when another tab goes to the next question', () => {
    const composer = document.createElement('textarea');
    document.body.append(composer);
    render(
      <ChatQuestionPicker
        card={card}
        questions={[asks('Ship it?'), asks('Tag it?')]}
        onAnswer={() => true}
        onDismiss={() => true}
      />,
    );
    composer.focus();
    act(() =>
      keepQuestionDraft(card, {
        index: 1,
        answers: [
          { picks: [0], other: null },
          { picks: [], other: null },
        ],
      }),
    );
    expect(screen.getByText('Tag it?')).toBeTruthy();
    expect(document.activeElement).toBe(composer);
    composer.remove();
  });

  // What breaks this: Next becoming a disabled Send under the focus, which
  // drops it to the page, where a letter picks nothing.
  it('goes on taking the options’ keys after Next', () => {
    const onAnswer = vi.fn(() => true);
    render(
      <ChatQuestionPicker
        questions={[asks('Ship it?'), asks('Tag it?')]}
        onAnswer={onAnswer}
        onDismiss={() => true}
      />,
    );
    fireEvent.change(field(), { target: { value: 'later' } });
    const next = screen.getByRole('button', { name: 'common.chat.question.next' });
    next.focus();
    fireEvent.click(next);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Yes/ }));
    const focused = document.activeElement ?? document.body;
    // Copying is not an answer.
    fireEvent.keyDown(focused, { key: 'a', metaKey: true });
    fireEvent.keyDown(focused, { key: 'b' });
    fireEvent.click(submit());
    expect(onAnswer).toHaveBeenCalledWith([
      { picks: [], other: 'later' },
      { picks: [1], other: null },
    ]);
  });
});
