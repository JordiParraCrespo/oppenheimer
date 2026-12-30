import { describe, expect, it } from 'vitest';
import { readAnswer, readOptionLabel, splitQuestion } from './question-text';

describe('splitQuestion', () => {
  it('sets what was said before the question apart from it', () => {
    expect(
      splitQuestion(
        'Today a tab keeps the last 5 chats. A reload loses them. How far should it go?',
      ),
    ).toEqual({
      context: 'Today a tab keeps the last 5 chats. A reload loses them.',
      question: 'How far should it go?',
    });
  });

  // What breaks this: a fragment ("Redis?") drawn as the question, the rest in quiet ink.
  it.each([
    'Which branch?',
    'Which branch? Main is frozen.',
    'Keep the old one? Or drop it for good?',
    'Pick a branch.',
    'Should we use a store, e.g. Redis?',
    'Which cache fits: Redis vs. Postgres with a table?',
    'Should I email Dr. Smith about the new release?',
    'Which fix (see No. 5) goes in?',
    'Which of these\nfiles should I delete?',
    'Which one?\n- A. Foo\n- B. Bar?',
    '',
  ])('leaves whole what it cannot tell apart: %j', (text) => {
    expect(splitQuestion(text)).toEqual({ context: null, question: text });
  });

  it('starts the question at its own first word, past an abbreviation inside it', () => {
    expect(splitQuestion('The release is ready. Should I email Dr. Smith about it?')).toEqual({
      context: 'The release is ready.',
      question: 'Should I email Dr. Smith about it?',
    });
  });
});

describe('readAnswer', () => {
  it('takes the mark off each pick, and off nothing else', () => {
    expect(readAnswer('A (Recommended), B')).toBe('A, B');
    expect(readAnswer('B; A (Recommended)')).toBe('B; A');
    for (const answer of ['(Recommended)', 'the (recommended) one']) {
      expect(readAnswer(answer)).toBe(answer);
    }
  });
});

describe('readOptionLabel', () => {
  it('takes the mark off the end of a label, and only there', () => {
    expect(readOptionLabel('More chats (Recommended)')).toEqual({
      label: 'More chats',
      recommended: true,
    });
    for (const label of ['(Recommended)', 'The (recommended) setup', 'main']) {
      expect(readOptionLabel(label)).toEqual({ label, recommended: false });
    }
  });
});
