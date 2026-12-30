import type { ChatPicker } from './agent-screens';
import type { AnswerDropped } from './session-chat-question';

const ENTER = '\r';
const ESCAPE = '\u001b';
const CTRL_U = '\u0015';

/** How long the screen may take to show the words as they were typed, before they are typed again. */
const SHOWN_WITHIN_MS = 1500;
/** How often the screen is looked at for a cursor that moves. */
const LOOK_MS = 60;
/** How many times words are typed: each time as slow again as the last. */
const TRIES = 3;

/** What an answer's keys are typed through. */
interface AnswerKeys {
  keys: readonly string[];
  gapMs: number;
  type: (key: string) => void;
  /** Whether it is still the question, and the terminal, that was answered. */
  stands: () => boolean;
  /** The picker as drawn; undefined where the agent's is not read (`readAgentPicker`). */
  picker: () => ChatPicker | undefined;
  onDropped: (why: AnswerDropped) => void;
}

/**
 * Types an answer, each key a gap after the last one went: a page out of sight
 * runs its timers late, and those set up front would all go at once. Where the
 * field for the person's words can be read (ZCode's), the screen says that it
 * opened, that it holds the words, and that it took them; what was lost is
 * typed again, slower. ZCode drops a key that comes before it has drawn the
 * last one, as on a busy host. A picker that an answer cut short, or the person
 * in the terminal, has begun to answer is left alone: the keys count from its start.
 */
export function typeAnswer({ keys, gapMs, type, stands, picker, onDropped }: AnswerKeys): void {
  let last: string | null = null;
  let words: string[] = [];
  let tries = 1;
  let waited = 0;

  /** Leaves the picker where the terminal, or a Dismiss, goes on: Escape in an open field only closes it. */
  const giveUp = () => {
    if (picker()?.field) type(ESCAPE);
    onDropped('lost');
  };

  /** The keys to type again before `key`, for the screen not to show what the last ones did; none when it does. */
  const lost = (key: string): readonly string[] | null => {
    const drawn = picker()?.field;
    if (key === CTRL_U && drawn === null && last !== null) return [last];
    if (key !== ENTER || !drawn) return null;
    if (words.length === 0) return [ENTER];
    return holds(drawn, words.join('')) ? null : [CTRL_U, ...words];
  };

  const next = ([key, ...rest]: readonly string[], checked = true) => {
    if (key === undefined) return;
    if (!stands()) return onDropped('gone');
    const gap = gapMs * tries;
    const again = checked ? lost(key) : null;
    if (again && waited < SHOWN_WITHIN_MS) {
      waited += gap;
      setTimeout(() => next([key, ...rest]), gap);
      return;
    }
    waited = 0;
    if (again) {
      if (tries === TRIES) return giveUp();
      tries += 1;
      return next([...again, key, ...rest], false);
    }
    words = key === CTRL_U || key === ENTER ? [] : [...words, key];
    last = key;
    type(key);
    if (rest.length > 0) setTimeout(() => next(rest), gap);
  };
  setTimeout(() => (picker()?.begun ? giveUp() : next(keys)), 0);
}

/** Whether the rows, each cut where the field wrapped it, are these words. */
function holds(rows: readonly string[], words: string): boolean {
  let rest = words.trim();
  for (const row of rows) {
    const shown = row.trim();
    if (!rest.startsWith(shown)) return false;
    rest = rest.slice(shown.length).trimStart();
  }
  return rest === '';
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
export function pickOption({ keys, type, onDropped }: OptionKeys): void {
  const step = (tries: number) => {
    const left = keys();
    const key = left?.[0];
    if (left === null || key === undefined) return onDropped('gone');
    type(key);
    if (key === ENTER) return;
    const moved = (waited: number) => {
      const now = keys();
      if (now?.length !== left.length) return step(1);
      if (waited < SHOWN_WITHIN_MS) return void setTimeout(() => moved(waited + LOOK_MS), LOOK_MS);
      return tries === TRIES ? onDropped('lost') : step(tries + 1);
    };
    setTimeout(() => moved(LOOK_MS), LOOK_MS);
  };
  step(1);
}
