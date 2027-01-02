import { describe, expect, it } from 'vitest';
import { fillSlots } from '../fill-slots.js';
import { capitalised, escapeRegExp, lastFourOf, utf8ByteLength } from '../index.js';
import { oneLine } from '../one-line.js';

describe('oneLine', () => {
  // Regression: a line break in what a model wrote opens a new line of the prompt it is put in.
  it('leaves one space for each run of blanks, and none at the ends', () => {
    expect(oneLine('  a\n\n b\t c ')).toBe('a b c');
  });
});

describe('fillSlots', () => {
  it('fills each slot, every time it stands there', () => {
    expect(fillSlots('p', '{{who}} asks {{what}} of {{who}}', { who: 'Ana', what: 'it' })).toBe(
      'Ana asks it of Ana',
    );
  });

  // Regression: a pull request titled `{{secret}}` is filled in as if the prompt had said it.
  it('puts a value in as it is given, and reads no slot in it', () => {
    expect(fillSlots('p', '{{title}}', { title: '{{secret}} $& $1', secret: 'x' })).toBe(
      '{{secret}} $& $1',
    );
  });

  it('refuses a slot with no value, and names the prompt and the slot', () => {
    expect(() => fillSlots('core/turn', 'Hi {{name}}', {})).toThrow('core/turn');
    expect(() => fillSlots('core/turn', 'Hi {{name}}', {})).toThrow('{{name}}');
  });
});

describe('escapeRegExp', () => {
  // Regression: a dot in a host's name matched any letter, so a sign-in link of another host passed.
  it('makes a pattern that matches the text and nothing that only looks like it', () => {
    const text = 'a.b (c) [d] $1 ^x|y* {2}+?\\';
    const pattern = new RegExp(`^${escapeRegExp(text)}$`);
    expect(pattern.test(text)).toBe(true);
    expect(pattern.test(text.replace('.', 'x'))).toBe(false);
  });
});

describe('capitalised', () => {
  it('raises the first letter and leaves the rest', () => {
    expect(capitalised('fix the CI')).toBe('Fix the CI');
    expect(capitalised('')).toBe('');
  });
});

describe('lastFourOf', () => {
  // What breaks this: more of a stored secret shown than what tells two of them apart.
  it('answers four characters, or what a shorter one has', () => {
    expect(lastFourOf('crsr_0123456789')).toBe('6789');
    expect(lastFourOf('abc')).toBe('abc');
  });
});

describe('utf8ByteLength', () => {
  // Each edge of a length, and one past it; a lone surrogate is written as U+FFFD, three bytes.
  it.each([
    ['', 0],
    ['\u{7f}', 1],
    ['\u{80}', 2],
    ['\u{7ff}', 2],
    ['\u{800}', 3],
    ['\u{ffff}', 3],
    ['\u{10000}', 4],
    ['\u{d800}', 3],
    ['añ😀', 7],
  ])('counts %j as the bytes it is stored in', (text, bytes) => {
    expect(utf8ByteLength(text)).toBe(bytes);
    expect(new TextEncoder().encode(text)).toHaveLength(bytes);
  });
});
