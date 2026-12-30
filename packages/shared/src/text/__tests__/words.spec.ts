import { describe, expect, it } from 'vitest';
import { fillSlots } from '../fill-slots.js';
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
