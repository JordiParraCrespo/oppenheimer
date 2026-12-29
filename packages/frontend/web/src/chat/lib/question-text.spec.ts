import { describe, expect, it } from 'vitest';
import { readOptionLabel, splitQuestion } from './question-text';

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

  // What breaks this: words dropped, or the last remark drawn as the question.
  it('leaves whole a lone question, and a text that does not end on one', () => {
    for (const text of ['Which branch?', 'Which branch? Main is frozen.', 'Pick a branch.', '']) {
      expect(splitQuestion(text)).toEqual({ context: null, question: text });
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
