import type { CheckedPicker } from '@oppenheimer/shared/sessions';
import type { ChatPicker } from './agent-screens';
import type { AnswerDropped } from './session-chat-question';

const ENTER = '\r';
const ESCAPE = '\u001b';

/** How often the screen is looked at for what a key did. */
const LOOK_MS = 60;
/** How long the end of words that a full box does not show is given to be drawn. */
const UNSEEN_END_MS = 600;
/** How long the screen may take to show what was typed, before it is typed again. */
const SHOWN_WITHIN_MS = 1500;
/** How long an option, or an Enter, may take to be acted on. Neither is pressed again: come late, a second would undo the first, or answer the next question. */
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

interface CheckedAnswerKeys extends AnswerKeys, Omit<CheckedPicker, 'reviews'> {
  /** Whether the review it shows is of this answer (`CheckedPicker.reviews`). */
  reviews: (shown: string) => boolean;
  /** The picker as last drawn (`readAgentPicker`). */
  picker: () => ChatPicker | null;
}

/**
 * Types an answer into a picker that can lose a key (ZCode drops one that comes
 * before it has drawn the last, as on a busy host): each key once the screen
 * shows what the last one did, words checked together, and the last, which
 * sends, not on a review that says another answer. A picker that the person in
 * the terminal, or an answer cut short, has begun to answer is left alone: the
 * keys count from its start.
 */
export async function typeCheckedAnswer(answer: CheckedAnswerKeys): Promise<void> {
  const { type, stands, picker, openField } = answer;
  const giveUp = () => answer.onDropped(stands() ? 'lost' : 'gone');
  let keys = answer.keys;
  let unseen = false;
  while (keys.length > 0) {
    await sees(() => !stands() || picker() !== null, TAKEN_WITHIN_MS);
    const now = picker();
    if (!stands() || !now) return giveUp();
    if (keys === answer.keys && now.begun) return giveUp();
    const [key = ''] = keys;
    const last = keys.length === 1;
    // Anywhere else than where the keys count to, someone else has answered too.
    if (last !== now.reviews) return giveUp();
    if (last && !(sentAs(now, answer.reviews) ?? !unseen)) return giveUp();
    if (key === openField) {
      const enter = keys.indexOf(ENTER);
      if (!(await writeWords(answer, keys.slice(2, enter)))) return giveUp();
      keys = keys.slice(enter + 1);
      continue;
    }
    if (!(key === '1' && now.onFirst)) {
      type(key);
      const picks = /^\d$/.test(key);
      const acted = () => {
        const then = picker();
        if (!then) return last;
        const moved = then.edge !== now.edge;
        return picks ? moved || then.rows.join('\n') !== now.rows.join('\n') : moved;
      };
      if (!(await sees(() => !stands() || acted(), TAKEN_WITHIN_MS))) {
        // In a full box two options can share a row, which then says nothing of
        // the second: the review has to.
        if (!picks || !now.full) return giveUp();
        unseen = true;
      }
    }
    keys = keys.slice(1);
  }
}

/**
 * Puts the person's words in the picker's field, typed again and slower while
 * it does not hold them; false when it never does, or does not take them.
 */
async function writeWords(
  { gapMs, type, stands, picker, openField, clearField }: CheckedAnswerKeys,
  words: readonly string[],
): Promise<boolean> {
  const open = () => stands() && Boolean(picker()?.field);
  // One reading of a screen half drawn is no field closed.
  const stillOpen = async () => {
    await sees(() => !stands() || picker() !== null, TAKEN_WITHIN_MS);
    return open();
  };
  for (let slower = 1; slower <= TRIES && stands(); slower++) {
    if (!open()) type(openField);
    if (!(await sees(() => !stands() || open(), SHOWN_WITHIN_MS))) continue;
    for (const key of [clearField, ...words]) {
      // Closed by someone else, the picker would take the letters as its own keys.
      if (!(await stillOpen())) return false;
      type(key);
      await pause(gapMs * slower);
    }
    const written = await sees(() => holds(picker(), words.join('')), SHOWN_WITHIN_MS);
    if (written && picker()?.full) await pause(UNSEEN_END_MS);
    if (!(await stillOpen())) return false;
    if (written) {
      type(ENTER);
      return sees(() => !stands() || picker()?.field === null, TAKEN_WITHIN_MS);
    }
  }
  // Closes the field, for the terminal or a Dismiss to go on from there. In a
  // closed one it would decline the question, so only in one seen open.
  if (open()) type(ESCAPE);
  return false;
}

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

/** Whether the review is of this answer; null where its box may not show it whole. */
function sentAs({ rows, full }: ChatPicker, reviews: (shown: string) => boolean): boolean | null {
  const hint = rows.findIndex((row) => row.startsWith('Enter submits'));
  return full || hint < 0 ? null : reviews(rows.slice(0, hint).join(''));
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
