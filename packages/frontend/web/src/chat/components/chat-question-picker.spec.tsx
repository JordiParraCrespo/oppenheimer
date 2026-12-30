// @vitest-environment jsdom
import type { ChatAnswer } from '@oppenheimer/shared/sessions';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepQuestionDraft, questionDrafts } from '../lib/question-draft';
import { ChatQuestionPicker } from './chat-question-picker';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { n?: number }) =>
      values?.n === undefined ? key : `${key} ${values.n}`,
  }),
}));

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
const field = () =>
  screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: 'common.chat.question.ownAnswerLabel',
  });
const option = (name: RegExp) => screen.getByRole('button', { name });
const previous = () => option(/question\.previous/);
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

  // What breaks this: the answers lost with a dismissal that went nowhere, or a
  // second one pressed into the terminal before the first could land.
  it.each([
    ['a server refused', () => Promise.resolve(false), 0],
    ['was only typed towards a terminal', () => true, 10_000],
  ])('keeps the answers when a dismissal %s', async (_what, onDismiss, heldMs) => {
    vi.useFakeTimers();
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
    expect(submit().disabled).toBe(heldMs > 0);
    act(() => vi.advanceTimersByTime(heldMs));
    // Ready to be sent, or dismissed, again.
    expect(submit().disabled).toBe(false);
    vi.useRealTimers();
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

  it('leaves the focus in another field when that question has words, too', () => {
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
          { picks: [], other: 'v2' },
        ],
      }),
    );
    expect(field().value).toBe('v2');
    expect(document.activeElement).toBe(composer);
    composer.remove();
  });

  // What breaks this: Next becoming a disabled Send under the focus, which
  // drops it to the page, where a letter picks nothing.
  it('goes on taking the options’ keys after Next', () => {
    const onAnswer = vi.fn((_: ChatAnswer[]) => true);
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
    expect(onAnswer.mock.calls[0]?.[0]).toEqual([
      { picks: [], other: 'later' },
      { picks: [1], other: null },
    ]);
  });

  // What breaks this: the first letter of a message, or ⌘C, sent as the answer.
  it('sends nothing on a letter alone: it marks the option, and Enter on it sends', () => {
    const onAnswer = vi.fn((_: ChatAnswer[]) => true);
    render(
      <ChatQuestionPicker
        questions={[asks('Ship it?')]}
        onAnswer={onAnswer}
        onDismiss={() => true}
      />,
    );
    for (const held of ['metaKey', 'ctrlKey', 'altKey']) {
      fireEvent.keyDown(option(/Yes/), { key: 'b', [held]: true });
    }
    expect(option(/No/).getAttribute('aria-pressed')).toBe('false');
    fireEvent.keyDown(option(/Yes/), { key: 'b' });
    expect(onAnswer).not.toHaveBeenCalled();
    expect(option(/No/).getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(option(/No/));
    fireEvent.click(option(/No/));
    expect(onAnswer.mock.calls[0]?.[0]).toEqual([{ picks: [1], other: null }]);
  });

  it('is answered at once by its number', () => {
    const onAnswer = vi.fn((_: ChatAnswer[]) => true);
    render(
      <ChatQuestionPicker
        questions={[asks('Ship it?')]}
        onAnswer={onAnswer}
        onDismiss={() => true}
      />,
    );
    fireEvent.keyDown(option(/Yes/), { key: '2' });
    expect(onAnswer.mock.calls[0]?.[0]).toEqual([{ picks: [1], other: null }]);
  });

  // What breaks this: a question come back to with the focus on an option, so
  // the next letter replaces the words written there.
  it('goes back to a question on the words written there, and keeps the other answers', () => {
    const onAnswer = vi.fn((_: ChatAnswer[]) => true);
    render(
      <ChatQuestionPicker
        questions={[asks('Ship it?'), asks('Tag it?')]}
        onAnswer={onAnswer}
        onDismiss={() => true}
      />,
    );
    fireEvent.change(field(), { target: { value: 'after lunch' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    fireEvent.click(option(/No/));
    previous().focus();
    fireEvent.click(previous());
    expect(screen.getByText('Ship it?')).toBeTruthy();
    expect(field().value).toBe('after lunch');
    expect(document.activeElement).toBe(field());
    fireEvent.change(field(), { target: { value: 'after dinner' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    fireEvent.click(submit());
    expect(onAnswer.mock.calls[0]?.[0]).toEqual([
      { picks: [], other: 'after dinner' },
      { picks: [1], other: null },
    ]);
  });

  // What breaks this: a card with kept words taking the focus from a message
  // being written, the rest of which then goes into the answer.
  it('opens on the words kept, but not over a message being written', () => {
    keepQuestionDraft(card, { index: 0, answers: [{ picks: [], other: 'later' }] });
    const picker = (
      <ChatQuestionPicker
        card={card}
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
    composer.remove();
    cleanup();
    render(picker);
    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe('later'.length);
  });

  // What breaks this: a Dismiss that looks dead while the server is asked, and
  // an answer sent to a card that is being dismissed.
  it('holds the card while a dismissal is on its way, and gives it back refused', async () => {
    let settle: (went: boolean) => void = () => {};
    const onAnswer = vi.fn((_: ChatAnswer[]) => true);
    const onDismiss = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          settle = resolve;
        }),
    );
    render(
      <ChatQuestionPicker
        card={card}
        questions={[asks('Ship it?')]}
        onAnswer={onAnswer}
        onDismiss={onDismiss}
      />,
    );
    fireEvent.change(field(), { target: { value: 'later' } });
    const dismiss = option(/question\.dismiss/);
    fireEvent.click(dismiss);
    fireEvent.click(dismiss);
    fireEvent.click(submit());
    fireEvent.click(option(/Yes/));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onAnswer).not.toHaveBeenCalled();
    // As a browser does to a control that is disabled under the focus.
    (document.activeElement as HTMLElement).blur();
    await act(async () => settle(false));
    expect(field().value).toBe('later');
    expect(document.activeElement).toBe(field());
    fireEvent.click(submit());
    expect(onAnswer).toHaveBeenCalledTimes(1);
  });

  // What breaks this: what the agent said before its question, or the option
  // it would take, left off the card.
  it('draws what was said before the question, and marks the recommended option', () => {
    render(
      <ChatQuestionPicker
        questions={[
          {
            ...asks('Two branches are open. Which one should it target?'),
            options: [
              { label: 'main (Recommended)', description: null },
              { label: 'next', description: null },
            ],
          },
        ]}
        onAnswer={() => true}
        onDismiss={() => true}
      />,
    );
    expect(screen.getByText('Two branches are open.')).toBeTruthy();
    expect(screen.getByText('Which one should it target?')).toBeTruthy();
    expect(screen.getByText('main')).toBeTruthy();
    expect(screen.getAllByText('common.chat.question.recommended')).toHaveLength(1);
  });

  // What breaks this: the focus moved to the first option by a refusal or a
  // step back, where Enter then answers for the person.
  it('comes back from a refusal, and to an answered question, on the option picked', async () => {
    const answers: ((went: boolean) => void)[] = [];
    render(
      <ChatQuestionPicker
        questions={[asks('Ship it?'), asks('Tag it?')]}
        onAnswer={() => new Promise<boolean>((resolve) => answers.push(resolve))}
        onDismiss={() => true}
      />,
    );
    option(/No/).focus();
    fireEvent.click(option(/No/));
    expect(document.activeElement).toBe(option(/Yes/));
    previous().focus();
    fireEvent.click(previous());
    expect(document.activeElement).toBe(option(/No/));
    fireEvent.click(option(/No/));
    fireEvent.keyDown(option(/Yes/), { key: 'b' });
    submit().focus();
    fireEvent.click(submit());
    (document.activeElement as HTMLElement).blur();
    await act(async () => answers[0]?.(false));
    expect(document.activeElement).toBe(option(/No/));
  });

  // What breaks this: Previous still under the focus on a middle question, so
  // the next letter picks an option over the words there.
  it('goes to the words of a middle question, whichever arrow led there', () => {
    render(
      <ChatQuestionPicker
        questions={[asks('Ship it?'), asks('Tag it?'), asks('Post it?')]}
        onAnswer={() => true}
        onDismiss={() => true}
      />,
    );
    fireEvent.click(option(/Yes/));
    fireEvent.change(field(), { target: { value: 'v2' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(screen.getByText('Post it?')).toBeTruthy();
    previous().focus();
    fireEvent.click(previous());
    expect(field().value).toBe('v2');
    expect(document.activeElement).toBe(field());
  });

  it('says which question was passed over while Send waits for it', () => {
    render(
      <ChatQuestionPicker
        questions={[asks('Ship it?'), asks('Tag it?'), asks('Post it?')]}
        onAnswer={() => true}
        onDismiss={() => true}
      />,
    );
    const next = () => fireEvent.click(option(/question\.nextQuestion/));
    const how = 'common.chat.question.one';
    fireEvent.click(option(/Yes/));
    next();
    expect(submit().disabled).toBe(true);
    expect(screen.getByText('common.chat.question.missing 2')).toBeTruthy();
    fireEvent.click(previous());
    expect(screen.getByText(how)).toBeTruthy();
    fireEvent.click(option(/Yes/));
    // Its own answer is the only one missing: how to give it, not that it is.
    expect(screen.getByText('Post it?')).toBeTruthy();
    expect(screen.getByText(how)).toBeTruthy();
  });
});
