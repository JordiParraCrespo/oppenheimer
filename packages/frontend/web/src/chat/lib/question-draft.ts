import type { ChatAnswer } from '@oppenheimer/shared/sessions';
import { z } from 'zod';
import { storedTexts } from '../../platform';

/**
 * What a person has answered so far on an agent's card of questions and not
 * sent, kept on this device while they are away from the chat (the kit's
 * `storedTexts`). One card per chat, which is all an agent can wait on, so
 * the next card takes the place of one that was answered elsewhere.
 */
export const questionDrafts = storedTexts('oppenheimer.question-draft.');

/** Whose card it is: the chat (a session's or a bot's id) and the card in it. */
export interface QuestionCardId {
  chatId: string;
  cardId: string;
}

/** The answers so far, one per question, and the question the person was on. */
export interface QuestionDraft {
  index: number;
  answers: ChatAnswer[];
}

const place = z.number().int().nonnegative();
const keptSchema = z.object({
  cardId: z.string(),
  index: place,
  answers: z.array(z.object({ picks: z.array(place), other: z.string().nullable() })),
});

function parse(text: string, cardId: string): QuestionDraft | null {
  let stored: unknown;
  try {
    stored = JSON.parse(text);
  } catch {
    return null;
  }
  const draft = keptSchema.safeParse(stored);
  return draft.success && draft.data.cardId === cardId ? draft.data : null;
}

/** The answers in `text`, what the chat keeps, when they are this card's and still fit its `questions`. */
export function parseQuestionDraft(
  text: string,
  cardId: string,
  questions: readonly { options: readonly unknown[] }[],
): QuestionDraft | null {
  const draft = parse(text, cardId);
  if (!draft || draft.answers.length !== questions.length || !questions[draft.index]) return null;
  const fits = questions.every(({ options }, i) =>
    draft.answers[i]?.picks.every((pick) => pick < options.length),
  );
  return fits ? { index: draft.index, answers: draft.answers } : null;
}

export function keepQuestionDraft({ chatId, cardId }: QuestionCardId, draft: QuestionDraft): void {
  questionDrafts.write(chatId, JSON.stringify({ cardId, ...draft }));
}

/** Once the card is known to be answered or dismissed. A newer card's answers in the same chat stay. */
export function forgetQuestionDraft(card: QuestionCardId): void {
  if (parse(questionDrafts.read(card.chatId), card.cardId)) questionDrafts.write(card.chatId, '');
}
