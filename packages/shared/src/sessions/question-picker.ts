/** What an agent's question picker is answered with, and how one says it is (`question-keys.ts`). */

/** What the person chose for one question: the options picked, by index, and an answer of their own. */
export interface ChatAnswer {
  picks: readonly number[];
  /** Their own words, in place of an option (single) or beside the picks (several). */
  other: string | null;
}

/** The part of a question its keys depend on. */
export interface KeyedQuestion {
  multiSelect: boolean;
  options: readonly unknown[];
}

/** The part of a question that a review of its answer says. */
export interface ReviewedQuestion extends KeyedQuestion {
  header: string | null;
  options: readonly { label: string }[];
}

/** What a picker that can lose a key is checked with. */
export interface CheckedPicker {
  /** Opens the field for the person's own words, and empties it: the two keys before the words. */
  openField: string;
  clearField: string;
  /** Whether its review of these answers is drawn whole in a box this many columns wide inside. */
  fits(
    width: number,
    questions: readonly ReviewedQuestion[],
    answers: readonly ChatAnswer[],
  ): boolean;
  /** Whether the rows of its box, at the review before the last key, which sends, say these answers whole and nothing else. */
  reviews(
    shown: readonly string[],
    questions: readonly ReviewedQuestion[],
    answers: readonly ChatAnswer[],
  ): boolean;
}

/** How one agent's question picker is answered: the keys, one write each, and the gap between two. */
export interface QuestionPicker {
  keys(questions: readonly KeyedQuestion[], answers: readonly ChatAnswer[]): string[];
  gapMs: number;
  /** For one that can lose a key (ZCode): what the screen is checked with as its keys are typed. */
  checked?: CheckedPicker;
}

/** The person's own words for a picker's field, or none. A newline in them would be Enter, so it becomes a space. */
export const ownWords = (answer: ChatAnswer): string | null =>
  answer.other?.replace(/\s*\n\s*/g, ' ').trim() || null;

export const UNANSWERED: ChatAnswer = { picks: [], other: null };
