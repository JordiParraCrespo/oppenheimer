import {
  type ChatAnswer,
  type KeyedQuestion,
  ownWords,
  type QuestionPicker,
  type ReviewedQuestion,
  UNANSWERED,
} from './question-picker.js';
import { cellsOf } from './terminal-cells.js';

/** How ZCode's question is answered: its keys, and its own review, which says what it took. */

const ENTER = '\r';
const CTRL_U = '\u0015';
const ZCODE_FIELD = { openField: 'o', clearField: CTRL_U };
/** A run of emoji, with what joins and colours them. */
const EMOJI =
  /(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u200d|\ufe0f)+/gu;
const ASTRAL = /[\u{10000}-\u{10ffff}]/u;

/** The words as ZCode's field can take them: an emoji with a character of two code units in it named, any other such character marked as missing. */
const inOneUnit = (words: string) =>
  words
    .replace(EMOJI, (emoji) => (ASTRAL.test(emoji) ? '(emoji)' : emoji))
    .replace(new RegExp(ASTRAL, 'gu'), '\ufffd');

/**
 * The keys that answer ZCode's `AskUserQuestion`, one write each. Played into
 * CLI 0.18.0 in tmux: a number moves the cursor to its option, or ticks it where
 * several go, and Enter moves on; `s` skips it. `o` opens a field for the
 * person's words, Enter puts them in, and one more moves on. The field takes no
 * paste, no character of two code units, and none that comes before it has drawn
 * the last one, so each is a write of its own; Ctrl+U first, for the words of
 * a try that lost some. Then a review, for a lone question too, where Enter
 * sends.
 */
function zcodeQuestionKeys(
  questions: readonly KeyedQuestion[],
  answers: readonly ChatAnswer[],
): string[] {
  const keys = questions.flatMap((question, index) => {
    const answer = answers[index] ?? UNANSWERED;
    const other = ownWords(answer);
    const words = other
      ? [ZCODE_FIELD.openField, ZCODE_FIELD.clearField, ...Array.from(inOneUnit(other)), ENTER]
      : [];
    if (question.multiSelect) {
      const ticks = answer.picks.map((pick) => String(pick + 1));
      return ticks.length + words.length > 0 ? [...ticks, ...words, ENTER] : ['s'];
    }
    return [...(other ? words : [String((answer.picks[0] ?? 0) + 1)]), ENTER];
  });
  return [...keys, ENTER];
}

/** What is compared of a review: not the blanks around its emoji, which a terminal may draw a cell off, nor the emoji (`emojiOf`). */
const compared = (text: string) => text.replace(EMOJI, ' ').replace(/\s+/g, ' ').trim();

/** The emoji of a text, skin tones too, without the joiners and selectors between them, which a terminal may drop. */
const emojiOf = (text: string) =>
  (text.match(EMOJI) ?? []).join('').replace(/[\u200d\ufe0f]/gu, '');

/**
 * Whether only its emoji tell this answer from another: the option picked from
 * any other of its question, or the person's words from those with one lost.
 */
const tellsByEmoji = ({ options }: ReviewedQuestion, answer: ChatAnswer): boolean =>
  emojiOf(answer.other ?? '') !== '' ||
  answer.picks.some((pick) => {
    const label = compared(options[pick]?.label ?? '');
    return options.some((option, index) => index !== pick && compared(option.label) === label);
  });

/** Whether these rows say `text` whole, wherever it wraps. */
function saysAll(rows: readonly string[], text: string): boolean {
  let rest = compared(text);
  for (const row of rows) {
    const shown = compared(row);
    if (!rest.startsWith(shown)) return false;
    rest = rest.slice(shown.length).trimStart();
  }
  return rest === '';
}

/** Where ZCode may break a line: after a blank, or a mark that joins two words. */
const WORD = /[^\s/.,:;]*[/.,:;]+|[^\s/.,:;]+|\s+/gu;

/** How many rows a line takes, wrapped between its words. */
function rowsOf(line: string, width: number): number {
  let rows = 1;
  let used = 0;
  for (const word of line.match(WORD) ?? []) {
    const cells = cellsOf(word);
    if (word.trim() === '') used += used === 0 ? 0 : cells;
    else if (used + cells <= width) used += cells;
    else {
      if (used > 0) rows += 1;
      used = 0;
      // One longer than a row goes on over the next ones, no character on two.
      for (const character of word) {
        const next = used + cellsOf(character);
        if (next > width) rows += 1;
        used = next > width ? cellsOf(character) : next;
      }
    }
  }
  return rows;
}

/** The rows that ZCode's box has for what it says, whatever that is. */
const ROOM = 6;
/** What its hint begins with, on a row of any width. */
const REVIEW_HINT_START = 'Enter submits';
const REVIEW_HINT = `${REVIEW_HINT_START}, Tab edits, Esc declines`;

/** ZCode's review: a row for each question, its header and what was answered, in the order it was ticked. */
function zcodeReview(
  questions: readonly ReviewedQuestion[],
  answers: readonly ChatAnswer[],
): string {
  return questions
    .map(({ header, multiSelect, options }, index) => {
      const answer = answers[index] ?? UNANSWERED;
      const other = ownWords(answer);
      const one = other ? [] : [answer.picks[0] ?? 0];
      const picks = (multiSelect ? answer.picks : one).map((pick) => options[pick]?.label);
      const said = other ? [...picks, inOneUnit(other)] : picks;
      return `${header ?? ''}: ${said.join(', ') || '(not answered)'}`;
    })
    .join('\n');
}

/** Whether its box is at the review of these answers: drawn to its hint, and saying them whole. */
function reviews(
  shown: readonly string[],
  questions: readonly ReviewedQuestion[],
  answers: readonly ChatAnswer[],
): boolean {
  const hint = shown.findIndex((row) => row.startsWith(REVIEW_HINT_START));
  if (hint < 0) return false;
  const rows = shown.slice(0, hint);
  const said = zcodeReview(questions, answers);
  if (!saysAll(rows, said)) return false;
  const byEmoji = questions.some((question, index) =>
    tellsByEmoji(question, answers[index] ?? UNANSWERED),
  );
  return !byEmoji || emojiOf(rows.join('')) === emojiOf(said);
}

/**
 * ZCode takes the person's words a character at a time, so a long answer waits
 * this often: 20 ms lost none of them on an idle machine, and 60 two of 160 on
 * a busy one, which the chat sees on the screen and types again.
 */
export const ZCODE_QUESTIONS: QuestionPicker = {
  keys: zcodeQuestionKeys,
  gapMs: 60,
  checked: {
    ...ZCODE_FIELD,
    fits: (width, questions, answers) =>
      [...zcodeReview(questions, answers).split('\n'), REVIEW_HINT].reduce(
        (rows, line) => rows + rowsOf(line, width),
        0,
      ) <= ROOM,
    reviews,
  },
};
