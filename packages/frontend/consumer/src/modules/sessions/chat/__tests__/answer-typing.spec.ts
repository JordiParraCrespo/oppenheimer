// @vitest-environment node
import { questionPickerOf } from '@oppenheimer/shared/sessions';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { typeAnswer } from '../answer-typing';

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
  return { type, field: () => shown, seen };
}

function answered(other: string | null, host: Host = {}) {
  const { type, field, seen } = picker(host);
  const { keys, gapMs } = questionPickerOf('zcode');
  const onDropped = vi.fn();
  typeAnswer({
    keys: keys([{ multiSelect: false, options: ['Red'] }], [{ picks: other ? [] : [0], other }]),
    gapMs,
    type,
    stands: () => true,
    field,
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

// What breaks this: an option picked after an answer cut short, its number taken for words.
it('leaves the field an answer cut short left open, before anything else', () => {
  expect(answered(null, { open: 'use the' })).toMatchObject({ answer: 'option 1', sent: true });
  expect(answered(WORDS, { open: 'use the' })).toMatchObject(taken);
  // A second Escape would decline the question.
  const stuck = answered(null, { open: 'use the', drops: (key) => key === '\u001b' });
  expect(stuck).toMatchObject({ keys: 1, sent: false, dropped: ['lost'] });
});

// What breaks this: half an answer sent, or a card that says it is on its way for good.
it('gives up rather than send words that the field never holds', () => {
  expect(answered(WORDS, { drops: (key) => key === 'w' })).toMatchObject({
    sent: false,
    dropped: ['lost'],
  });
});
