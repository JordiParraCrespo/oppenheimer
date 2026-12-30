// @vitest-environment node
import { questionPickerOf } from '@oppenheimer/shared/sessions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pickOption, typeAnswer } from '../answer-typing';

/**
 * An answer typed into a stand-in for ZCode's picker, which drops a key that
 * comes before it has drawn the last one, and whose screen is read a quarter
 * of a second late (`READ_EVERY_MS`), as the real one's is.
 */

const WIDTH = 12;
const READ_LATE_MS = 250;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

interface Host {
  /** Whether it loses this key, the `count`th, `since` milliseconds after the last. */
  drops?: (key: string, count: number, since: number) => boolean;
  /** What its field holds as the answer starts; closed without. */
  open?: string;
}

function picker({ drops = () => false, open }: Host) {
  let held = open ?? null;
  const drawn = () =>
    held === '' ? [''] : (held?.match(new RegExp(`.{1,${WIDTH}}`, 'g')) ?? null);
  let shown: readonly string[] | null = drawn();
  let picked = '';
  let review = false;
  let last = 0;
  const seen = { answer: null as string | null, sent: false, astray: '', keys: 0 };
  const take = (key: string) => {
    if (held !== null) {
      if (key === '\u0015') held = '';
      else if (key === '\u001b') held = null;
      else if (key === '\r') {
        picked = held;
        held = null;
      } else held += key;
    } else if (key === 'o') held = '';
    else if (/^\d$/.test(key)) picked = `option ${key}`;
    else if (key !== '\r') seen.astray += key;
    else if (review) Object.assign(seen, { sent: true, answer: picked });
    else review = true;
  };
  const type = (key: string) => {
    seen.keys += 1;
    const since = Date.now() - last;
    last = Date.now();
    if (!drops(key, seen.keys, since)) take(key);
    setTimeout(() => {
      shown = drawn();
    }, READ_LATE_MS);
  };
  return { type, read: () => ({ field: shown, begun: shown !== null }), seen };
}

function answered(other: string | null, host: Host = {}) {
  const { type, read, seen } = picker(host);
  const { keys, gapMs } = questionPickerOf('zcode');
  const onDropped = vi.fn();
  typeAnswer({
    keys: keys([{ multiSelect: false, options: ['Red'] }], [{ picks: other ? [] : [0], other }]),
    gapMs,
    type,
    stands: () => true,
    picker: read,
    onDropped,
  });
  vi.advanceTimersByTime(60_000);
  return { ...seen, dropped: onDropped.mock.calls.flat() };
}

const WORDS = 'use the one we run now';
const taken = { answer: WORDS, sent: true, astray: '', dropped: [] };

it('types the words once where none is lost, however late the screen is read', () => {
  // `o`, Ctrl+U, the words, and an Enter each for the field, the question and the review.
  expect(answered(WORDS)).toEqual({ ...taken, keys: WORDS.length + 5 });
});

// What breaks this: an answer sent with letters missing.
it('types the words again when the field lost some, slower until it loses none', () => {
  expect(answered(WORDS, { drops: (_, count) => count === 6 || count === 9 })).toMatchObject(taken);
  const slow = (key: string, _: number, since: number) => /\w/.test(key) && since < 150;
  expect(answered(WORDS, { drops: slow })).toMatchObject(taken);
});

// What breaks this: the words read as the picker's own keys, where `s` skips.
it('waits for the field to open, and opens it again', () => {
  expect(answered(WORDS, { drops: (_, count) => count === 1 })).toMatchObject(taken);
});

it('presses Enter again when the field did not take it', () => {
  const enter = 2 + WORDS.length + 1;
  expect(answered(WORDS, { drops: (_, count) => count === enter })).toMatchObject(taken);
});

// What breaks this: an answer sent again from its first key, which unticks what
// the last try ticked, or answers the second question with the first one's.
it('leaves alone a question already begun, and closes the field left open', () => {
  expect(answered(WORDS, { open: 'use the' })).toMatchObject({
    keys: 1,
    sent: false,
    dropped: ['lost'],
  });
});

// What breaks this: half an answer sent, or a card that says it is on its way for good.
it('gives up rather than send words that the field never holds', () => {
  expect(answered(WORDS, { drops: (key) => key === 'w' })).toMatchObject({
    sent: false,
    dropped: ['lost'],
  });
});

describe('an option picked with the arrows', () => {
  const [ONCE, ALWAYS, DENY] = [0, 1, 2];
  const steps = (cursor: number, to: number) => [
    ...Array<string>(Math.abs(to - cursor)).fill(to > cursor ? 'down' : 'up'),
    '\r',
  ];

  function picked(to: number, drops: (count: number) => boolean = () => false) {
    let cursor = DENY;
    let shown: number | null = DENY;
    let count = 0;
    const seen = { took: null as number | null };
    const onDropped = vi.fn();
    pickOption({
      keys: () => (shown === null ? null : steps(shown, to)),
      type: (key) => {
        count += 1;
        if (drops(count)) return;
        if (key === '\r') seen.took = cursor;
        else cursor = Math.max(ONCE, Math.min(DENY, cursor + (key === 'up' ? -1 : 1)));
        const drawn = seen.took === null ? cursor : null;
        setTimeout(() => {
          shown = drawn;
        }, READ_LATE_MS);
      },
      onDropped,
    });
    vi.advanceTimersByTime(60_000);
    return { ...seen, dropped: onDropped.mock.calls.flat() };
  }

  // What breaks this: Enter on "Always allow", since one of two arrows was lost.
  it('is the one asked for, whichever arrow is lost', () => {
    for (const to of [ONCE, ALWAYS]) {
      expect(picked(to)).toEqual({ took: to, dropped: [] });
      for (const lost of [1, 2]) {
        const { took } = picked(to, (count) => count === lost && !(to === ALWAYS && lost === 2));
        expect(took, `${to} without key ${lost}`).toBe(to);
      }
    }
  });

  it('is none when the cursor does not move', () => {
    expect(picked(ONCE, () => true)).toEqual({ took: null, dropped: ['lost'] });
  });
});
