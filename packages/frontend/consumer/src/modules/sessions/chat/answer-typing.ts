import type { ChatPicker } from './agent-screens';
import type { AnswerDropped } from './session-chat-question';

const ENTER = '\r';
const ESCAPE = '\u001b';
const CTRL_U = '\u0015';
/** Opens ZCode's field for the person's own words. */
const OPEN_FIELD = 'o';

/** How often the screen is looked at for what a key did. */
const LOOK_MS = 60;
/** How long an option may take to be drawn as picked. One that was already is drawn no differently. */
const PICKED_WITHIN_MS = 600;
/** How long the screen may take to show what was typed, before it is typed again. */
const SHOWN_WITHIN_MS = 1500;
/** How long an Enter may take to be acted on. It is never pressed again: come late, two would answer two things. */
const TAKEN_WITHIN_MS = 5000;
/** How many times words, or an arrow, are typed; words each time slower than the last. */
const TRIES = 3;

const pause = (ms: number) => new Promise<void>((over) => setTimeout(over, ms));

/** Looks until `shown` is so; false when it is not within that time. */
async function sees(shown: () => boolean, withinMs: number): Promise<boolean> {
  const until = Date.now() + withinMs;
  while (!shown()) {
    if (Date.now() >= until) return false;
    await pause(LOOK_MS);
  }
  return true;
}

/** What an answer's keys are typed through. */
interface AnswerKeys {
  keys: readonly string[];
  gapMs: number;
  type: (key: string) => void;
  /** Whether it is still the question, and the terminal, that was answered. */
  stands: () => boolean;
  onDropped: (why: AnswerDropped) => void;
}

/**
 * Types an answer, each key a gap after the last one went: a page out of sight
 * runs its timers late, and those set up front would all go at once.
 */
export function typeAnswer({ keys, gapMs, type, stands, onDropped }: AnswerKeys): void {
  const next = ([key, ...rest]: readonly string[]) => {
    if (key === undefined) return;
    if (!stands()) return onDropped('gone');
    type(key);
    if (rest.length > 0) setTimeout(() => next(rest), gapMs);
  };
  setTimeout(() => next(keys), 0);
}

interface SeenAnswerKeys extends AnswerKeys {
  /** What the picker says before the last key (`QuestionPicker.review`). */
  review: string;
  /** The picker as last drawn (`readAgentPicker`). */
  picker: () => ChatPicker | null;
}

/**
 * Types an answer into a picker that can lose a key (ZCode drops one that comes
 * before it has drawn the last, as on a busy host): each key goes once the
 * screen shows what the last one did, and the one that sends only on a review
 * that says what was answered. A picker that the person in the terminal, or an
 * answer cut short, has begun to answer is left alone: the keys count from its start.
 */
export async function typeSeenAnswer(answer: SeenAnswerKeys): Promise<void> {
  const { gapMs, type, stands, picker, onDropped } = answer;
  const over = () => !stands();
  const giveUp = () => onDropped(over() ? 'gone' : 'lost');
  await sees(() => over() || picker() !== null, TAKEN_WITHIN_MS);
  if (picker()?.begun !== false) return giveUp();

  let keys = answer.keys;
  while (keys.length > 0) {
    const [key = ''] = keys;
    const before = picker();
    if (over() || !before) return onDropped('gone');
    const left = keys.length - 1;
    if (left === 0 && saysOther(before, answer.review)) return giveUp();
    if (key === OPEN_FIELD) {
      const enter = keys.indexOf(ENTER);
      // Without the Ctrl+U before the words: each try types its own.
      if (!(await writeWords(answer, keys.slice(2, enter)))) return giveUp();
      keys = keys.slice(enter + 1);
      continue;
    }
    type(key);
    if (/^\d$/.test(key)) {
      await sees(() => over() || !sameRows(picker(), before), PICKED_WITHIN_MS);
      await pause(gapMs);
    } else {
      const moved = () => {
        const now = picker();
        return now === null ? left === 0 : now.edge !== before.edge;
      };
      if (!(await sees(() => over() || moved(), TAKEN_WITHIN_MS))) return giveUp();
    }
    keys = keys.slice(1);
  }
}

/**
 * Puts the person's words in the picker's field, typed again and slower while
 * it does not hold them; false when it never does, or does not take them.
 */
async function writeWords(
  { gapMs, type, stands, picker }: SeenAnswerKeys,
  words: readonly string[],
): Promise<boolean> {
  const field = () => picker()?.field ?? null;
  for (let slower = 1; slower <= TRIES; slower++) {
    if (!field()) type(OPEN_FIELD);
    if (!(await sees(() => !stands() || field() !== null, SHOWN_WITHIN_MS))) continue;
    for (const key of [CTRL_U, ...words]) {
      if (!stands()) return false;
      type(key);
      await pause(gapMs * slower);
    }
    if (await sees(() => holds(picker(), words.join('')), SHOWN_WITHIN_MS)) {
      // The end of words too long for the box is not seen to be drawn.
      if (picker()?.full) await pause(PICKED_WITHIN_MS);
      type(ENTER);
      return sees(() => !stands() || field() === null, TAKEN_WITHIN_MS);
    }
  }
  // Closes the field, for the terminal or a Dismiss to go on from there. In a
  // closed one it would decline the question, so only in one seen open.
  if (stands() && field()) type(ESCAPE);
  return false;
}

const sameRows = (now: ChatPicker | null, before: ChatPicker) =>
  now !== null && now.edge === before.edge && now.rows.join('\n') === before.rows.join('\n');

/** Whether the field holds these words, each of its rows cut where it wrapped; as many of them as a full box shows. */
function holds(picker: ChatPicker | null, words: string): boolean {
  const full = picker?.full === true;
  let rest = words.trim();
  for (const row of picker?.field ?? []) {
    const shown = row.trim();
    const same = [...shown].every((c, at) => c === rest[at] || (full && rest[at] === ' '));
    if (!same) return false;
    rest = rest.slice(shown.length).trimStart();
  }
  return rest === '' || (full && rest !== words.trim());
}

/** What is compared of a review: not where it wraps, nor its emoji, which a terminal may draw a cell off. */
const compared = (text: string) => text.replace(/\s|\ufe0f|\ufffd|\p{Extended_Pictographic}/gu, '');

/** Whether the review says another answer than this one; not told from one its box cannot show whole. */
function saysOther({ rows, full }: ChatPicker, review: string): boolean {
  const hint = rows.findIndex((row) => row.startsWith('Enter submits'));
  return !full && hint >= 0 && compared(rows.slice(0, hint).join('')) !== compared(review);
}

/** What an option of a dialog with no numbers is picked through. */
interface OptionKeys {
  /** The keys from where the cursor is drawn now; none once the dialog is gone. */
  keys: () => readonly string[] | null;
  type: (key: string) => void;
  onDropped: (why: AnswerDropped) => void;
}

/**
 * Walks to an option with the arrows, each one pressed once the last is seen
 * to have moved the cursor, and Enter only on the option itself: with an arrow
 * lost, "Allow once" would be the "Always allow" under it.
 */
export async function pickOption({ keys, type, onDropped }: OptionKeys): Promise<void> {
  let tries = 0;
  for (;;) {
    const left = keys();
    const key = left?.[0];
    if (left === null || key === undefined) return onDropped('gone');
    type(key);
    tries += 1;
    const moved = () => keys()?.length !== left.length;
    if (key === ENTER) {
      if (!(await sees(moved, TAKEN_WITHIN_MS))) onDropped('lost');
      return;
    }
    if (await sees(moved, SHOWN_WITHIN_MS)) tries = 0;
    else if (tries === TRIES) return onDropped('lost');
  }
}
