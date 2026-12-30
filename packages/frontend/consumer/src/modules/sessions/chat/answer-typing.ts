import type { AnswerDropped } from './session-chat-question';

const ENTER = '\r';
const ESCAPE = '\u001b';
const CTRL_U = '\u0015';

/** How long the screen may take to show the words as they were typed, before they are typed again. */
const SHOWN_WITHIN_MS = 1500;
/** How many times words are typed: each time as slow again as the last. */
const TRIES = 3;

/** What an answer's keys are typed through. */
interface AnswerKeys {
  keys: readonly string[];
  gapMs: number;
  type: (key: string) => void;
  /** Whether it is still the question, and the terminal, that was answered. */
  stands: () => boolean;
  /**
   * The rows of the field that takes the person's words, as drawn: none while
   * it is closed, undefined where the agent's is not read (`readAgentField`).
   */
  field: () => readonly string[] | null | undefined;
  onDropped: (why: AnswerDropped) => void;
}

/**
 * Types an answer, each key a gap after the last one went: a page out of sight
 * runs its timers late, and those set up front would all go at once. Where the
 * field for the person's words can be read (ZCode's), the screen says that it
 * opened, that it holds the words, and that it took them; what was lost is
 * typed again, slower. ZCode drops a key that comes before it has drawn the
 * last one, as on a busy host.
 */
export function typeAnswer({ keys, gapMs, type, stands, field, onDropped }: AnswerKeys): void {
  let last: string | null = null;
  let words: string[] = [];
  let tries = 1;
  let waited = 0;

  /**
   * The keys to type again before `key`, for the screen not to show what the
   * last ones did: null when it does, empty when nothing typed again would help.
   */
  const lost = (key: string): readonly string[] | null => {
    const drawn = field();
    // Never a second Escape: where the first closed the field, it declines the question.
    if (last === ESCAPE) return drawn ? [] : null;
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
      if (again.length === 0 || tries === TRIES) return onDropped('lost');
      tries += 1;
      return next([...again, key, ...rest], false);
    }
    words = key === CTRL_U || key === ENTER ? [] : [...words, key];
    last = key;
    type(key);
    if (rest.length > 0) setTimeout(() => next(rest), gap);
  };
  // Words an answer cut short left there: the field would take a pick for more of them.
  setTimeout(() => next(field() ? [ESCAPE, ...keys] : keys), 0);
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
