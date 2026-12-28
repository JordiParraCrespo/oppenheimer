import { describe, expect, it } from 'vitest';
import type { SessionDecisionQuestion } from '../../schemas/session-decision.schema.js';
import { permissionKeys, questionKeys, questionPickerOf } from '../question-keys.js';

/**
 * The keys that answer Claude Code's question picker. Each case is one that
 * was played into Claude Code 2.1 in tmux and answered what it says here; a
 * change that breaks one sends the person's answer to the wrong option, or
 * leaves the agent waiting on a picker nobody sees.
 */
const DOWN = '\u001b[B';
const RIGHT = '\u001b[C';
const LEFT = '\u001b[D';

const scope: SessionDecisionQuestion = {
  header: 'Scope',
  question: 'What should the design system cover?',
  multiSelect: false,
  options: [
    { label: 'Tokens only', description: null },
    { label: 'Tokens and components', description: null },
    { label: 'Everything', description: null },
  ],
};
const platforms: SessionDecisionQuestion = {
  header: 'Platforms',
  question: 'Which platforms should it target?',
  multiSelect: true,
  options: [
    { label: 'Web', description: null },
    { label: 'iOS', description: null },
    { label: 'Android', description: null },
  ],
};

describe('questionKeys', () => {
  it('answers a lone choice with its number, which sends it', () => {
    expect(questionKeys([scope], [{ picks: [2], other: null }])).toEqual(['3']);
  });

  it('answers a lone choice in words on the row after the options', () => {
    expect(questionKeys([scope], [{ picks: [], other: 'Only icons' }])).toEqual([
      '4',
      'Only icons',
      '\r',
    ]);
  });

  it('ticks several, walks to the question’s Submit and sends the review', () => {
    expect(questionKeys([platforms], [{ picks: [0, 2], other: null }])).toEqual([
      '1',
      '3',
      DOWN,
      DOWN,
      DOWN,
      DOWN,
      '\r',
      '1',
    ]);
  });

  it('types an own answer beside the picks on its row, then leaves it for Submit', () => {
    expect(questionKeys([platforms], [{ picks: [1], other: 'Linux\nand BSD' }])).toEqual([
      '2',
      DOWN,
      DOWN,
      DOWN,
      'Linux and BSD',
      DOWN,
      '\r',
      '1',
    ]);
  });

  it('answers each tab in turn, then submits the review', () => {
    expect(
      questionKeys(
        [scope, platforms],
        [
          { picks: [1], other: null },
          { picks: [0], other: null },
        ],
      ),
    ).toEqual(['2', '1', DOWN, DOWN, DOWN, DOWN, '\r', '1']);
  });
});

// The keys that answer Qwen Code's dialog, each case played into 0.28.4 and
// 0.33.1 in tmux. What breaks these: Claude Code's keys typed into it, which
// left a question with several answers waiting for good, and recorded the
// second question's answer as the first's.
describe("Qwen Code's question picker", () => {
  const { keys, gapMs } = questionPickerOf('qwen');

  it('answers a lone choice as Claude Code’s is, by number or in words', () => {
    expect(keys([scope], [{ picks: [2], other: null }])).toEqual(['3']);
    expect(keys([scope], [{ picks: [], other: 'Only icons' }])).toEqual(['4', 'Only icons', '\r']);
  });

  it('ticks each pick with Space, and sends a lone question with nothing after its Enter', () => {
    expect(keys([platforms], [{ picks: [0, 2], other: null }])).toEqual(['1', ' ', '3', ' ', '\r']);
    expect(keys([platforms], [{ picks: [1], other: 'Linux\nand BSD' }])).toEqual([
      '2',
      ' ',
      '4',
      'Linux and BSD',
      '\r',
    ]);
  });

  it('answers each tab in turn, then sends the review with Enter', () => {
    expect(
      keys(
        [scope, platforms],
        [
          { picks: [1], other: null },
          { picks: [0], other: null },
        ],
      ),
    ).toEqual(['2', '1', ' ', '\r', '\r']);
  });

  // 0.28.4 moves on by two tabs after typed words, which skipped a question.
  it('finds the next question from the first tab after an answer in words', () => {
    expect(
      keys(
        [scope, platforms, scope],
        [
          { picks: [], other: 'Icons' },
          { picks: [], other: 'Linux' },
          { picks: [], other: 'Fonts' },
        ],
      ),
    ).toEqual([
      ...['4', 'Icons', '\r', LEFT, LEFT, RIGHT],
      ...['4', 'Linux', '\r', LEFT, LEFT, LEFT, RIGHT, RIGHT],
      ...['4', 'Fonts', '\r', '\r'],
    ]);
  });

  it('waits out the 150 ms it takes to move to the next question', () => {
    expect(gapMs).toBeGreaterThan(150);
  });
});

describe('questionPickerOf', () => {
  it('answers any agent without a picker of its own as Claude Code', () => {
    const claude = questionPickerOf('claude-code');
    expect(claude).toEqual({ keys: questionKeys, gapMs: 120 });
    expect(questionPickerOf(null)).toBe(claude);
    expect(questionPickerOf('grok')).toBe(claude);
    expect(questionPickerOf('toString')).toBe(claude);
  });
});

describe('permissionKeys', () => {
  it('answers a permission dialog with the option’s number, counted from one', () => {
    expect(permissionKeys(0)).toEqual(['1']);
    expect(permissionKeys(2)).toEqual(['3']);
  });
});
