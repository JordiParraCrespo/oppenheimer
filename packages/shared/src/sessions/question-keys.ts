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

/** How one agent's question picker is answered: the keys, one write each, and the gap between two. */
export interface QuestionPicker {
  keys(questions: readonly KeyedQuestion[], answers: readonly ChatAnswer[]): string[];
  gapMs: number;
}

/**
 * The gap between the keys that answer Claude Code's picker: it redraws after
 * each one and reads the next against what it drew.
 */
export const QUESTION_KEY_GAP_MS = 120;

const DOWN = '\u001b[B';
const RIGHT = '\u001b[C';
const LEFT = '\u001b[D';
const ENTER = '\r';
const SPACE = ' ';

/** The person's own words for a picker's field, or none. A newline in them would be Enter, so it becomes a space. */
const ownWords = (answer: ChatAnswer): string | null =>
  answer.other?.replace(/\s*\n\s*/g, ' ').trim() || null;

const UNANSWERED: ChatAnswer = { picks: [], other: null };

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

const QUESTION_PICKERS: Partial<Record<CodingAgentId, QuestionPicker>> = {
  'claude-code': CLAUDE_CODE_QUESTIONS,
  qwen: QWEN_QUESTIONS,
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
