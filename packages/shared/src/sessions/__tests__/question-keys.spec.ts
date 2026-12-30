import { describe, expect, it } from 'vitest';
import type { SessionDecisionQuestion } from '../../schemas/session-decision.schema.js';
import {
  type ChatAnswer,
  permissionKeys,
  questionKeys,
  questionPickerOf,
} from '../question-keys.js';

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

const dozen: SessionDecisionQuestion = {
  header: 'Letter',
  question: 'Which letter?',
  multiSelect: false,
  options: [...'ABCDEFGHIJKL'].map((label) => ({ label, description: null })),
};
const down = (times: number) => Array<string>(times).fill(DOWN);
const up = (times: number) => Array<string>(times).fill('\u001b[A');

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

/**
 * Codex's, OpenCode's and Antigravity's pickers. Each case was played into the
 * CLI in tmux (Codex 0.180.0, OpenCode 1.19.6, Antigravity 1.6.4) and its
 * conversation kept the answers said here.
 */
const paste = (words: string) => `\u001b[200~${words}\u001b[201~`;
const word = (other: string) => ({ picks: [], other });
const pick = (...picks: number[]) => ({ picks, other: null });

describe("Codex's question picker", () => {
  const { keys } = questionPickerOf('codex');

  // What breaks this: a key after the last pick lands in Codex's prompt.
  it('answers each question with its number, the last of which sends them all', () => {
    expect(keys([scope], [pick(1)])).toEqual(['2']);
    expect(keys([scope, scope], [pick(1), pick(0)])).toEqual(['2', '1']);
  });

  // What breaks this: typed words, which Codex still holds back as the Enter
  // comes, so it asks to send the question with no answer.
  it('pastes words of the person’s own into the notes of the row Codex adds', () => {
    expect(keys([scope, scope], [word('use\nduckdb'), pick(0)])).toEqual([
      DOWN,
      DOWN,
      DOWN,
      '\t',
      paste('use duckdb'),
      '\r',
      '1',
    ]);
  });
});

describe("OpenCode's question picker", () => {
  const { keys } = questionPickerOf('opencode');

  it('answers a lone choice by number or in words, which sends it with no review', () => {
    expect(keys([scope], [pick(1)])).toEqual(['2']);
    expect(keys([scope], [word('Only icons')])).toEqual(['4', paste('Only icons'), '\r']);
  });

  it('leaves a question that takes several with Tab, and confirms the review', () => {
    expect(keys([platforms, scope], [{ picks: [0, 2], other: 'TV' }, pick(1)])).toEqual([
      '1',
      '3',
      '4',
      paste('TV'),
      '\r',
      '\t',
      '2',
      '\r',
    ]);
    expect(keys([platforms], [pick(1)])).toEqual(['2', '\t', '\r']);
  });

  // What breaks this: a row past the ninth typed as two digits, the first of
  // which picks another option, or walked to from wherever the person left the
  // cursor in the terminal.
  it('walks to a row that has no number', () => {
    expect(keys([dozen], [pick(10)])).toEqual(['\t', ...down(10), '\r']);
    expect(keys([{ ...dozen, multiSelect: true }], [{ picks: [10, 1], other: 'TV' }])).toEqual([
      '\t',
      '\t',
      '2',
      ...down(9),
      '\r',
      ...down(2),
      '\r',
      paste('TV'),
      '\r',
      '\t',
      '\r',
    ]);
  });
});

describe("Antigravity's question picker", () => {
  const { keys } = questionPickerOf('antigravity');

  it('answers one choice by number or in words, with no review after the last', () => {
    expect(keys([scope, scope], [pick(1), word('Only icons')])).toEqual([
      '2',
      '4',
      paste('Only icons'),
      '\r',
    ]);
  });

  // What breaks this: a second Enter after the words, which answers the next
  // question with whatever its cursor is on.
  it('sends the ticks with one Enter, the words’ own when there are some', () => {
    expect(keys([platforms], [pick(0, 2)])).toEqual(['1', '3', '\r']);
    expect(keys([platforms], [{ picks: [0], other: 'TV' }])).toEqual(['1', '4', paste('TV'), '\r']);
  });

  // What breaks this: a row past the ninth typed as two digits, the first of
  // which picks another option, or walked to from wherever the person left the
  // cursor in the terminal.
  it('walks to a row that has no number', () => {
    expect(keys([dozen], [word('TV')])).toEqual([...up(12), ...down(12), '\r', paste('TV'), '\r']);
    expect(keys([{ ...dozen, multiSelect: true }], [pick(10, 1)])).toEqual([
      ...up(12),
      '2',
      ...down(9),
      ' ',
      '\r',
    ]);
  });
});

describe("Grok's question picker", () => {
  const { keys } = questionPickerOf('grok');
  const one = { multiSelect: false, options: ['Red', 'Blue'] };
  const several = { multiSelect: true, options: ['Top', 'Side', 'Back'] };

  // What breaks this: a review Grok does not have, whose key would land in its
  // prompt, or words typed before their field is open, where a digit in them picks.
  it('answers each question in turn, by number or in the field z opens, with no review', () => {
    expect(
      keys(
        [one, several, one],
        [
          { picks: [1], other: null },
          { picks: [0, 2], other: 'and 2 more' },
          { picks: [0], other: null },
        ],
      ),
    ).toEqual(['2', '1', '3', 'z', '\u001b[200~and 2 more\u001b[201~', '\r', '1']);
    expect(keys([several], [{ picks: [1], other: null }])).toEqual(['2', '\r']);
    expect(keys([one], [{ picks: [], other: 'My 1 color' }])).toEqual([
      'z',
      '\u001b[200~My 1 color\u001b[201~',
      '\r',
    ]);
  });
});

describe('ZCode', () => {
  const { keys, gapMs, checked } = questionPickerOf('zcode');
  const one = { multiSelect: false, options: ['Red', 'Blue'] };
  const several = { multiSelect: true, options: ['Top', 'Side', 'Back'] };

  // What breaks this: the review left standing, or a number taken for an answer
  // where it only moves the cursor.
  it('moves on from each question with Enter, and sends from the review', () => {
    expect(
      keys(
        [one, several],
        [
          { picks: [1], other: null },
          { picks: [0, 2], other: null },
        ],
      ),
    ).toEqual(['2', '\r', '1', '3', '\r', '\r']);
    expect(keys([one], [{ picks: [0], other: null }])).toEqual(['1', '\r', '\r']);
  });

  // What breaks this: words given in one write, of which its field keeps the first letter.
  it('types the words of the person a character at a time', () => {
    expect(gapMs).toBeGreaterThan(20);
    expect(keys([one], [{ picks: [], other: 'a é' }])).toEqual([
      'o',
      '\u0015',
      'a',
      ' ',
      'é',
      '\r',
      '\r',
      '\r',
    ]);
    expect(keys([several], [{ picks: [1], other: 'ok' }])).toEqual([
      '2',
      'o',
      '\u0015',
      'o',
      'k',
      '\r',
      '\r',
      '\r',
    ]);
  });

  // What breaks this: an answer of one emoji, which its field takes no part of, sent as no answer.
  it('says where an emoji stood, which the field cannot take', () => {
    const typed = keys([one], [{ picks: [], other: 'ok 👍🏽👩‍💻!' }]).join('');
    expect(typed).toBe('o\u0015ok (emoji)!\r\r\r');
    const others = keys([one], [{ picks: [], other: '𠮷野 ©👩‍⚕️ 1' }]).join('');
    expect(others).toBe('o\u0015\ufffd野 (emoji) 1\r\r\r');
    // Those of one unit it takes, and a flag is one emoji.
    const kept = keys([one], [{ picks: [], other: '© 2026 ✅ 🇪🇸' }]).join('');
    expect(kept).toBe('o\u0015© 2026 ✅ (emoji)\r\r\r');
  });

  // What breaks this: a right answer held back as a wrong one, or a wrong one sent.
  it('says what its review will, for the answer to be checked before it is sent', () => {
    const labelled = (header: string, multiSelect: boolean, ...labels: string[]) => ({
      header,
      multiSelect,
      options: labels.map((label) => ({ label })),
    });
    const [colour, sides] = [
      labelled('Colour', false, 'Red', 'Blue'),
      labelled('Sides', true, 'Top', 'Side', 'Back'),
    ];
    const hint = 'Enter submits, Tab';
    const reviews = (shown: string[], ...answers: ChatAnswer[]) =>
      checked?.reviews([...shown, hint, 'edits, Esc declines', ''], [colour, sides], answers);
    const none = { picks: [], other: null };
    const picked = [
      { picks: [1], other: null },
      { picks: [2, 0], other: null },
    ];
    const own = [
      { picks: [0], other: 'ok 👍' },
      { picks: [1], other: 'mine' },
    ];
    // Wherever it wraps.
    expect(reviews(['Colour: Blue', 'Sides: Back,', 'Top'], ...picked)).toBe(true);
    expect(reviews(['Colour: Red', 'Sides: Back, Top'], ...picked)).toBe(false);
    expect(reviews(['Colour: Blue', 'Sides: Back'], ...picked)).toBe(false);
    expect(reviews(['Colour: ok (emoji)', 'Sides: Side, mine'], ...own)).toBe(true);
    expect(reviews(['Colour: ok(emoji)', 'Sides: Side, mine'], ...own)).toBe(false);
    expect(reviews(['Colour: Red', 'Sides: (not answered)'], none, none)).toBe(true);
    // Drawn only as far as its answers.
    const undrawn = ['Colour: Blue', 'Sides: Back, Top', ''];
    expect(checked?.reviews(undrawn, [colour, sides], picked)).toBe(false);
  });

  // What breaks this: the thumb up sent for the thumb down, or a label refused
  // whose emoji a terminal draws another way, though every answer is told by its words.
  it('goes by the emoji of a review only where they alone tell one of its answers', () => {
    const asked = (...labels: string[]) => [
      { header: 'Vote', multiSelect: false, options: labels.map((label) => ({ label })) },
    ];
    const reviews = (said: string, answer: ChatAnswer, ...labels: string[]) =>
      checked?.reviews([`Vote: ${said}`, 'Enter submits'], asked(...labels), [answer]);
    const second = { picks: [1], other: null };
    expect(reviews('👎', second, '👍', '👎')).toBe(true);
    expect(reviews('👍', second, '👍', '👎')).toBe(false);
    expect(reviews('Yes ✅', second, 'Yes', 'Yes ✅')).toBe(true);
    expect(reviews('Yes', second, 'Yes', 'Yes ✅')).toBe(false);
    expect(reviews('Fast', second, 'Slow', '🚀 Fast')).toBe(true);
    // The joiner, which a terminal may draw none of.
    expect(reviews('👩💻', { picks: [0], other: null }, '👩‍💻', '👨‍💻')).toBe(true);
    expect(reviews('👨💻', { picks: [0], other: null }, '👩‍💻', '👨‍💻')).toBe(false);
    // On any tick, of any question.
    const both = [
      { header: 'Pace', multiSelect: false, options: [{ label: 'Slow' }, { label: 'Fast' }] },
      {
        header: 'Vote',
        multiSelect: true,
        options: ['OK', '👍', '👎'].map((label) => ({ label })),
      },
    ];
    const ticked = [second, { picks: [0, 2], other: null }];
    const says = (said: string) =>
      checked?.reviews(['Pace: Fast', `Vote: ${said}`, 'Enter submits'], both, ticked);
    expect([says('OK, 👎'), says('OK, 👍')]).toEqual([true, false]);
    const own = { picks: [], other: 'go ❤️ now' };
    expect(reviews('go ❤ now', own, 'Yes')).toBe(true);
    expect(reviews('go now', own, 'Yes')).toBe(false);
  });

  // What breaks this: a minute of typing for an answer that its box cuts, or one
  // refused that has just the room.
  it('says whether its review has room for the answer', () => {
    const colour = { header: 'Colour', multiSelect: false, options: [{ label: 'Red' }] };
    const fits = (width: number, count: number, other: string | null) =>
      checked?.fits(width, Array(count).fill(colour), Array(count).fill({ picks: [0], other }));
    // Its hint takes two of the six rows at 36 columns, and one at 80.
    expect([fits(36, 4, null), fits(36, 5, null)]).toEqual([true, false]);
    expect([fits(80, 5, null), fits(80, 6, null)]).toEqual([true, false]);
    const words = 'word '.repeat(26).trim();
    expect([fits(36, 1, words), fits(36, 1, `${words} word`)]).toEqual([true, false]);
    expect([fits(36, 1, 'x'.repeat(108)), fits(36, 1, 'x'.repeat(109))]).toEqual([true, false]);
    // The hint to the last column, and a path that goes on into the next words.
    expect([fits(38, 5, null), fits(37, 5, null)]).toEqual([true, false]);
    expect(fits(36, 1, `${'x'.repeat(108)} more`)).toBe(false);
    // Two cells a character, and a line that breaks after a slash.
    expect([fits(36, 1, '漢'.repeat(54)), fits(36, 1, '漢'.repeat(55))]).toEqual([true, false]);
    // Of which an odd row holds one less than half.
    expect([fits(37, 1, '漢'.repeat(54)), fits(37, 1, '漢'.repeat(55))]).toEqual([true, false]);
    for (const mark of ['.', ',', ':', ';']) {
      const said = `some${mark}pathway${mark}`;
      const nineOrTen = [fits(36, 1, said.repeat(9)), fits(36, 1, said.repeat(10))];
      expect(nineOrTen, mark).toEqual([true, false]);
    }
    expect([
      fits(36, 1, 'some/pathway/'.repeat(9)),
      fits(36, 1, 'some/pathway/'.repeat(10)),
    ]).toEqual([true, false]);
  });

  it('skips one of several left without an answer, which Enter would not leave', () => {
    expect(keys([several], [{ picks: [], other: null }])).toEqual(['s', '\r']);
  });
});

describe('Hermes', () => {
  const { keys } = questionPickerOf('hermes');
  const one = { multiSelect: false, options: ['Zero', 'None'] };
  const several = { multiSelect: true, options: ['Zero', 'None', 'Both'] };

  // What breaks this: a review Hermes does not have, whose key would land in its
  // prompt, or words typed before the field of the last row is open.
  it('answers each question in turn, by number or in its last row, with no review', () => {
    expect(
      keys(
        [several, one],
        [
          { picks: [0], other: 'and 2 more' },
          { picks: [1], other: null },
        ],
      ),
    ).toEqual(['1', '4', '\r', '\u001b[200~and 2 more\u001b[201~', '\r', '2']);
    expect(keys([several], [{ picks: [0, 2], other: null }])).toEqual(['1', '3', '\r']);
    expect(keys([one], [{ picks: [], other: 'Mine' }])).toEqual([
      '3',
      '\u001b[200~Mine\u001b[201~',
      '\r',
    ]);
  });
});

describe('questionPickerOf', () => {
  it('answers any agent without a picker of its own as Claude Code', () => {
    const claude = questionPickerOf('claude-code');
    expect(claude).toEqual({ keys: questionKeys, gapMs: 120 });
    expect(questionPickerOf(null)).toBe(claude);
    expect(questionPickerOf('pi')).toBe(claude);
    expect(questionPickerOf('toString')).toBe(claude);
  });
});

describe('permissionKeys', () => {
  it('answers a permission dialog with the option’s number, counted from one', () => {
    expect(permissionKeys(0)).toEqual(['1']);
    expect(permissionKeys(2)).toEqual(['3']);
  });
});
