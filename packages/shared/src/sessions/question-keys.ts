import type { CodingAgentId } from '../agents/catalog.js';

/**
 * The keys that answer the decisions a session waits on, the way a person
 * would at the terminal. The console types them into a terminal it has open,
 * with the picker of the agent that asked ({@link questionPickerOf}), and the
 * control plane sends Claude Code's as `session.input` when an answer comes
 * from the Inbox, so both answer one picker one way.
 *
 * Each key is its own write, and a picker needs a moment between two to
 * redraw ({@link QuestionPicker.gapMs}): it reads the next key against what it
 * drew, and two keys in one read are not two presses.
 */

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
interface ReviewedQuestion extends KeyedQuestion {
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
  /** Whether the rows of its review, shown before the last key, which sends, say these answers and nothing else. */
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

/**
 * The gap between the keys that answer Claude Code's picker: it redraws after
 * each one and reads the next against what it drew.
 */
export const QUESTION_KEY_GAP_MS = 120;

const UP = '\u001b[A';
const DOWN = '\u001b[B';
const RIGHT = '\u001b[C';
const LEFT = '\u001b[D';
const ENTER = '\r';
const SPACE = ' ';
const TAB = '\t';

/** The person's own words for a picker's field, or none. A newline in them would be Enter, so it becomes a space. */
const ownWords = (answer: ChatAnswer): string | null =>
  answer.other?.replace(/\s*\n\s*/g, ' ').trim() || null;

const UNANSWERED: ChatAnswer = { picks: [], other: null };

const PASTE_START = '\u001b[200~';
const PASTE_END = '\u001b[201~';

/**
 * Words given to a field as one paste, whose end is its brackets'. Typed, an
 * agent may hold them back to see if more come, and an Enter in that moment
 * does something else: Codex 0.180.0 sent the question without its answer at
 * a gap of 120 ms, and with it at 200.
 */
export const pasted = (words: string): string =>
  `${PASTE_START}${words.replaceAll(PASTE_END, '')}${PASTE_END}`;

/**
 * The keys that answer Claude Code's `AskUserQuestion` picker the way a
 * person would at the terminal, one write each. Read off Claude Code 2.1's
 * picker, not its docs:
 *
 * - every question opens with the cursor on its first option, and a tab per
 *   question runs left to right;
 * - one choice: the option's number picks it and moves on. Its own answer is
 *   the row after the options ("Type something."): its number, the words,
 *   Enter;
 * - several: a number ticks its option and leaves the cursor where it is. The
 *   own answer is typed on that same row, reached with Down, which ticks it.
 *   The question's last row is Submit, Down again, and Enter moves on;
 * - then the review ("Submit answers" first), unless the only question was
 *   one choice, which a pick already sent.
 */
export function questionKeys(
  questions: readonly KeyedQuestion[],
  answers: readonly ChatAnswer[],
): string[] {
  const keys: string[] = [];
  questions.forEach((question, index) => {
    const answer = answers[index] ?? UNANSWERED;
    const count = question.options.length;
    const other = ownWords(answer);
    if (!question.multiSelect) {
      if (other) keys.push(String(count + 1), other, ENTER);
      else keys.push(String((answer.picks[0] ?? 0) + 1));
      return;
    }
    for (const pick of answer.picks) keys.push(String(pick + 1));
    if (other) keys.push(...Array<string>(count).fill(DOWN), other, DOWN);
    else keys.push(...Array<string>(count + 1).fill(DOWN));
    keys.push(ENTER);
  });
  const reviewed = questions.length > 1 || questions[0]?.multiSelect === true;
  if (reviewed) keys.push('1');
  return keys;
}

/**
 * The keys that answer Qwen Code's `ask_user_question` dialog, one write
 * each. Read off `AskUserQuestionDialog` in the bundles of 0.28.4 and 0.33.1,
 * and played into both in tmux:
 *
 * - it opens like Claude Code's, a tab per question with the cursor on the
 *   first option, and one choice is answered the same way: the option's
 *   number, or the number after the last, the words, Enter;
 * - several: a number only moves the cursor and Space ticks the option under
 *   it. The own answer is the row after the options, ticked by typing in it.
 *   There is no Submit row: Enter moves on from any row;
 * - then the review, with the cursor on "Submit answers", where a number
 *   moves the cursor too and Enter sends. A lone question has none: what
 *   follows its answer would land in the prompt.
 *
 * 0.28.4 reads the Enter after typed words twice, so with several questions
 * it moves on by two tabs and leaves one unanswered; 0.33.1 moves by one.
 * Left stops at the first tab, so walking there and back to the next question
 * lands on it in both.
 */
function qwenQuestionKeys(
  questions: readonly KeyedQuestion[],
  answers: readonly ChatAnswer[],
): string[] {
  const keys: string[] = [];
  questions.forEach((question, index) => {
    const answer = answers[index] ?? UNANSWERED;
    const own = String(question.options.length + 1);
    const other = ownWords(answer);
    if (question.multiSelect) {
      for (const pick of answer.picks) keys.push(String(pick + 1), SPACE);
      keys.push(...(other ? [own, other, ENTER] : [ENTER]));
    } else {
      keys.push(...(other ? [own, other, ENTER] : [String((answer.picks[0] ?? 0) + 1)]));
    }
    const next = index + 1;
    if (other && next < questions.length) {
      keys.push(...Array<string>(next + 1).fill(LEFT), ...Array<string>(next).fill(RIGHT));
    }
  });
  if (questions.length > 1) keys.push(ENTER);
  return keys;
}

/**
 * The keys that answer Codex's `request_user_input`, one write each. Played
 * into 0.180.0 in tmux: every question is one choice, and its number picks it
 * and moves on; the last one's sends them all, with no review. Codex adds a
 * last row of its own, "None of the above", whose notes (Tab) are where the
 * person's words go: Down to it, Tab, the words, Enter.
 */
function codexQuestionKeys(
  questions: readonly KeyedQuestion[],
  answers: readonly ChatAnswer[],
): string[] {
  return questions.flatMap((question, index) => {
    const answer = answers[index] ?? UNANSWERED;
    const other = ownWords(answer);
    if (!other) return [String((answer.picks[0] ?? 0) + 1)];
    return [...Array<string>(question.options.length).fill(DOWN), TAB, pasted(other), ENTER];
  });
}

/** How many rows of a dialog have a number to press: the digits 1 to 9. */
const NUMBERED_ROWS = 9;

/**
 * The keys that press `press` on a row of a dialog, whose number does the
 * same: only the first ones have one, so a later row is walked to from
 * `cursor`, the row the last key left it on.
 */
const rowKeys = (row: number, cursor: number, press: string): string[] =>
  row < NUMBERED_ROWS ? [String(row + 1)] : [...Array<string>(row - cursor).fill(DOWN), press];

/** Whether an answer walks to a row, which counts from the first one. */
const walks = (question: KeyedQuestion, answer: ChatAnswer): boolean =>
  answer.picks.some((pick) => pick >= NUMBERED_ROWS) ||
  (ownWords(answer) !== null && question.options.length >= NUMBERED_ROWS);

/** The keys that tick several rows, from the first down, and then the own answer's row. */
function tickKeys(picks: readonly number[], own: number | null, press: string): string[] {
  let cursor = 0;
  const rows = [...picks].sort((a, b) => a - b).map((row) => ({ row, with: press }));
  if (own !== null) rows.push({ row: own, with: ENTER });
  return rows.flatMap(({ row, with: key }) => {
    const keys = rowKeys(row, cursor, key);
    cursor = row;
    return keys;
  });
}

/**
 * The keys that answer OpenCode's `question`, one write each. Played into
 * 1.19.6 in tmux:
 *
 * - one choice: its number picks it and moves on; an answer of the person's
 *   own is the row after the options, its number, the words, Enter;
 * - several: a number ticks its option, and the row after them takes words
 *   the same way, ticked as Enter saves them. Tab moves on;
 * - then the review ("Confirm"), where Enter sends, unless the only question
 *   was one choice, which the pick already sent.
 *
 * A row past the ninth has no number: Down to it, then Enter. A person may
 * have left the cursor of the question on screen anywhere, and Up goes round,
 * so Tab goes once round the questions first, back to this one's first row.
 */
function openCodeQuestionKeys(
  questions: readonly KeyedQuestion[],
  answers: readonly ChatAnswer[],
): string[] {
  const reviewed = questions.length > 1 || questions[0]?.multiSelect === true;
  const tabs = questions.length + (reviewed ? 1 : 0);
  const keys = questions.flatMap((question, index) => {
    const answer = answers[index] ?? UNANSWERED;
    const other = ownWords(answer);
    const row = other ? question.options.length : null;
    const words = other ? [pasted(other), ENTER] : [];
    const top = index === 0 && walks(question, answer) ? Array<string>(tabs).fill(TAB) : [];
    if (question.multiSelect) return [...top, ...tickKeys(answer.picks, row, ENTER), ...words, TAB];
    return [...top, ...rowKeys(row ?? answer.picks[0] ?? 0, 0, ENTER), ...words];
  });
  return reviewed ? [...keys, ENTER] : keys;
}

/**
 * The keys that answer Antigravity's `ask_question`, one write each. Played
 * into 1.6.4 in tmux: one choice is answered by its number, which moves on;
 * several are ticked by their numbers, and Enter moves on. The row after the
 * options ("Write-in...") takes the person's words in both, its number, the
 * words, Enter, which moves on too. The last question sends: no review. A row
 * past the ninth has no number: Down to it, then Space to tick it, or Enter;
 * Up first, which stops at the first row, since a person may have left the
 * cursor of the question on screen anywhere.
 */
function antigravityQuestionKeys(
  questions: readonly KeyedQuestion[],
  answers: readonly ChatAnswer[],
): string[] {
  return questions.flatMap((question, index) => {
    const answer = answers[index] ?? UNANSWERED;
    const other = ownWords(answer);
    const row = other ? question.options.length : null;
    const words = other ? [pasted(other), ENTER] : [];
    const top =
      index === 0 && walks(question, answer) ? Array<string>(question.options.length).fill(UP) : [];
    if (question.multiSelect) {
      return [...top, ...tickKeys(answer.picks, row, SPACE), ...(other ? words : [ENTER])];
    }
    return [...top, ...rowKeys(row ?? answer.picks[0] ?? 0, 0, ENTER), ...words];
  });
}

/**
 * The keys that answer Grok's `ask_user_question`, one write each. Played into
 * 1.0.122 in tmux: one choice is answered by its number, which moves on;
 * several are ticked by their numbers, and Enter moves on. `z` opens a field
 * for the person's words in both, and Enter after them moves on too. The last
 * question sends: no review. Only the first nine options have a number, and
 * its reader leaves a question with more to the terminal.
 */
function grokQuestionKeys(
  questions: readonly KeyedQuestion[],
  answers: readonly ChatAnswer[],
): string[] {
  return questions.flatMap((question, index) => {
    const answer = answers[index] ?? UNANSWERED;
    const other = ownWords(answer);
    const words = other ? ['z', pasted(other), ENTER] : [];
    if (question.multiSelect) {
      return [...answer.picks.map((pick) => String(pick + 1)), ...(other ? words : [ENTER])];
    }
    return other ? words : [String((answer.picks[0] ?? 0) + 1)];
  });
}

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

/** What is compared of a review: not its emoji, nor the blanks around them, which a terminal may draw a cell off. */
const compared = (text: string) => text.replace(EMOJI, ' ').replace(/\s+/g, ' ').trim();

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

/** How many rows a line takes, wrapped between its words. */
function rowsOf(line: string, width: number): number {
  let [rows, used] = [1, 0];
  for (const word of line.split(/\s+/)) {
    const joined = used === 0 ? word.length : used + 1 + word.length;
    if (joined <= width) used = joined;
    else {
      // A word longer than a row goes on over the next ones.
      rows += (used === 0 ? 0 : 1) + Math.ceil(word.length / width) - 1;
      used = word.length % width || width;
    }
  }
  return rows;
}

/** The rows that ZCode's box has for what it says, whatever that is. */
const ZCODE_ROOM = 6;
const ZCODE_REVIEW_HINT = 'Enter submits, Tab edits, Esc declines';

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

/**
 * The keys that answer Hermes' `clarify`, one write each. Played into 1.1.0 in
 * tmux: one choice is answered by its number, which moves on; several are
 * ticked by their numbers, and Enter moves on. The row after the options takes
 * the person's words: its number, the words, Enter, with one more Enter before
 * the words where several go. The last question sends: no review.
 */
function hermesQuestionKeys(
  questions: readonly KeyedQuestion[],
  answers: readonly ChatAnswer[],
): string[] {
  return questions.flatMap((question, index) => {
    const answer = answers[index] ?? UNANSWERED;
    const other = ownWords(answer);
    const own = String(question.options.length + 1);
    if (question.multiSelect) {
      const ticks = answer.picks.map((pick) => String(pick + 1));
      return [...ticks, ...(other ? [own, ENTER, pasted(other), ENTER] : [ENTER])];
    }
    return other ? [own, pasted(other), ENTER] : [String((answer.picks[0] ?? 0) + 1)];
  });
}

const CLAUDE_CODE_QUESTIONS: QuestionPicker = {
  keys: questionKeys,
  gapMs: QUESTION_KEY_GAP_MS,
};

/**
 * Qwen moves to the next question 150 ms after an answer, and a key before
 * then still answers the last one: at Claude Code's 120 ms the second
 * question's answer replaced the first's (watched, 0.33.1).
 */
const QWEN_QUESTIONS: QuestionPicker = { keys: qwenQuestionKeys, gapMs: 250 };

/**
 * ZCode takes the person's words a character at a time, so a long answer waits
 * this often: 20 ms lost none of them on an idle machine, and 60 two of 160 on
 * a busy one, which the chat sees on the screen and types again.
 */
const ZCODE_QUESTIONS: QuestionPicker = {
  keys: zcodeQuestionKeys,
  gapMs: 60,
  checked: {
    ...ZCODE_FIELD,
    fits: (width, questions, answers) =>
      [...zcodeReview(questions, answers).split('\n'), ZCODE_REVIEW_HINT].reduce(
        (rows, line) => rows + rowsOf(line, width),
        0,
      ) <= ZCODE_ROOM,
    reviews: (shown, questions, answers) => saysAll(shown, zcodeReview(questions, answers)),
  },
};

const QUESTION_PICKERS: Partial<Record<CodingAgentId, QuestionPicker>> = {
  'claude-code': CLAUDE_CODE_QUESTIONS,
  codex: { keys: codexQuestionKeys, gapMs: QUESTION_KEY_GAP_MS },
  opencode: { keys: openCodeQuestionKeys, gapMs: QUESTION_KEY_GAP_MS },
  antigravity: { keys: antigravityQuestionKeys, gapMs: QUESTION_KEY_GAP_MS },
  qwen: QWEN_QUESTIONS,
  grok: { keys: grokQuestionKeys, gapMs: QUESTION_KEY_GAP_MS },
  zcode: ZCODE_QUESTIONS,
  hermes: { keys: hermesQuestionKeys, gapMs: QUESTION_KEY_GAP_MS },
};

/**
 * How the questions of `agent`'s dialog are answered; Claude Code's with none
 * named. An agent whose reader calls its question `AskUserQuestion` has the
 * console draw a picker for it: unless its dialog takes Claude Code's keys, it
 * needs an entry here and its reader names it as the call's `dialog`.
 */
export function questionPickerOf(agent: string | null): QuestionPicker {
  const own =
    agent !== null && Object.hasOwn(QUESTION_PICKERS, agent)
      ? QUESTION_PICKERS[agent as CodingAgentId]
      : undefined;
  return own ?? CLAUDE_CODE_QUESTIONS;
}

/**
 * The key that answers Claude Code's permission dialog: an option's number,
 * which picks it and sends it. `option` counts from 0, in screen order.
 */
export function permissionKeys(option: number): string[] {
  return [String(option + 1)];
}
