import type { ChatAnswer } from '@oppenheimer/shared/sessions';
import { useState } from 'react';
import { useStoredText } from '../../platform';
import {
  keepQuestionDraft,
  parseQuestionDraft,
  type QuestionCardId,
  type QuestionDraft,
  questionDrafts,
} from '../lib/question-draft';

/** Nothing is ever kept under it: what a card with no id of its own subscribes to. */
const NO_CHAT = '';

export const UNANSWERED: ChatAnswer = { picks: [], other: null };

/**
 * The answers so far on a card of questions, and their setter. What is kept on
 * this device for `card` is the state itself, so whoever writes or forgets it
 * is what the card shows; with no `card` they live in the component alone.
 */
export function useQuestionDraft(
  card: QuestionCardId | undefined,
  questions: readonly { options: readonly unknown[] }[],
): [QuestionDraft, (draft: QuestionDraft) => void] {
  const blank = { index: 0, answers: questions.map(() => UNANSWERED) };
  const [own, setOwn] = useState<QuestionDraft>(blank);
  const kept = useStoredText(questionDrafts, card?.chatId ?? NO_CHAT);
  if (!card) return [own, setOwn];
  return [
    parseQuestionDraft(kept, card.cardId, questions) ?? blank,
    (draft) => keepQuestionDraft(card, draft),
  ];
}
