// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  forgetQuestionDraft,
  keepQuestionDraft,
  parseQuestionDraft,
  type QuestionCardId,
  questionDrafts,
} from './question-draft';

const questions = [{ options: ['a', 'b'] }, { options: ['c'] }];
const readQuestionDraft = (card: QuestionCardId, asked: { options: string[] }[]) =>
  parseQuestionDraft(questionDrafts.read(card.chatId), card.cardId, asked);
const draft = {
  index: 1,
  answers: [
    { picks: [1], other: null },
    { picks: [], other: 'mine' },
  ],
};

describe('the answers kept for a card of questions', () => {
  // What breaks this: a late "it was sent" for one card wiping what the
  // person has since written on the next.
  it('are read for their own card, and forgotten only for it', () => {
    const card = { chatId: 'chat-1', cardId: 'card-1' };
    const later = { ...card, cardId: 'card-2' };
    keepQuestionDraft(card, draft);
    expect(readQuestionDraft(card, questions)).toEqual(draft);
    expect(readQuestionDraft(later, questions)).toBeNull();
    keepQuestionDraft(later, draft);
    forgetQuestionDraft(card);
    expect(readQuestionDraft(later, questions)).toEqual(draft);
    forgetQuestionDraft(later);
    expect(readQuestionDraft(later, questions)).toBeNull();
  });

  it('are not drawn when they do not fit the questions, or cannot be read', () => {
    const card = { chatId: 'chat-2', cardId: 'card-1' };
    keepQuestionDraft(card, draft);
    expect(readQuestionDraft(card, [{ options: ['a', 'b'] }])).toBeNull();
    expect(readQuestionDraft(card, [{ options: ['a'] }, { options: ['c'] }])).toBeNull();
    questionDrafts.write('chat-3', '{"cardId":');
    expect(readQuestionDraft({ chatId: 'chat-3', cardId: 'card-1' }, questions)).toBeNull();
  });
});
