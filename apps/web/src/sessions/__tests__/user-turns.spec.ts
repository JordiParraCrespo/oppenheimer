import { describe, expect, it } from 'vitest';
import { bubblesFor, findUserTurns, type TurnGrid } from '../session-terminal/lib/user-turns';

/**
 * `findUserTurns` decides which rows the console redraws as the reader's own
 * message (the artboard's `op-term__you`). Getting it wrong either way is
 * visible: a missed turn stays Claude's grey strip, and a false one puts a
 * bubble behind output the reader never wrote.
 *
 * A grid is written as text with the user background marked by `[` … `]`:
 * the brackets take no cell, everything between them is on the background.
 */
function grid(rows: string[]): TurnGrid {
  const cells = rows.map((row) => {
    const line: { char: string; user: boolean }[] = [];
    let user = false;
    for (const char of row) {
      if (char === '[') user = true;
      else if (char === ']') user = false;
      else line.push({ char, user });
    }
    return line;
  });
  const cols = Math.max(...cells.map((line) => line.length));
  return {
    lines: cells.length,
    cols,
    char: (line, x) => cells[line]?.[x]?.char ?? ' ',
    userBackground: (line, x) => cells[line]?.[x]?.user ?? false,
  };
}

describe('findUserTurns', () => {
  it('finds a message Claude Code drew: the pointer and its text on the background', () => {
    const turns = findUserTurns(
      grid(['', '[❯ Review the diff against CONTRIBUTING.md ]', '', '⏺ Read(CONTRIBUTING.md)']),
    );
    expect(turns).toEqual([{ line: 1, x: 0, pointerRow: 0, pointerX: 0, height: 1 }]);
  });

  it('keeps a wrapped or multi-line message as one turn', () => {
    const turns = findUserTurns(
      grid([
        '[❯ Review the diff. Leave inline comments only for real ]',
        '[  problems, then post one summary comment.             ]',
        '[  Approve, or the changes you need.                    ]',
        '⏺ On it.',
      ]),
    );
    expect(turns).toEqual([{ line: 0, x: 0, pointerRow: 0, pointerX: 0, height: 3 }]);
  });

  it('finds a message Codex drew, its padding rows and all', () => {
    // Codex pads the message with a blank row of the background either side;
    // a padding row left out stays its grey slab above or below the bubble.
    const turns = findUserTurns(
      grid([
        '>_ OpenAI Codex',
        '',
        '[               ]',
        '[› Hello world  ]',
        '[               ]',
        '',
        '• Working',
      ]),
    );
    expect(turns).toEqual([{ line: 2, x: 0, pointerRow: 1, pointerX: 0, height: 3 }]);
  });

  it('takes the image labels Codex draws above the pointer into the message', () => {
    const turns = findUserTurns(
      grid([
        '• Done.',
        '[                 ]',
        '[  Image #1        ]',
        '[                 ]',
        '[› What is this?  ]',
        '[                 ]',
      ]),
    );
    expect(turns).toEqual([{ line: 1, x: 0, pointerRow: 3, pointerX: 0, height: 5 }]);
  });

  it('leaves the padding under one Codex message to it, not to the next', () => {
    const turns = findUserTurns(
      grid([
        '[         ]',
        '[› first ]',
        '[         ]',
        '[         ]',
        '[› second]',
        '[         ]',
      ]),
    );
    expect(turns.map(({ line, pointerRow, height }) => ({ line, pointerRow, height }))).toEqual([
      { line: 0, pointerRow: 1, height: 4 },
      { line: 4, pointerRow: 0, height: 2 },
    ]);
  });

  it('keeps two messages on consecutive rows apart', () => {
    const turns = findUserTurns(grid(['[❯ first ]', '[❯ second ]']));
    expect(turns.map((turn) => turn.line)).toEqual([0, 1]);
  });

  it('finds a message drawn in from the margin', () => {
    const turns = findUserTurns(grid(['  [ ❯ indented ]']));
    expect(turns).toEqual([{ line: 0, x: 2, pointerRow: 0, pointerX: 3, height: 1 }]);
  });

  it('ignores grey that does not open on the pointer', () => {
    // The same grey behind a selected menu row, a highlighted diff line, a
    // status chip: none of them is something the reader wrote.
    expect(findUserTurns(grid(['[  selected option ]', '[+ added line ]']))).toEqual([]);
  });

  it('ignores a pointer on the background after other output on the row', () => {
    expect(findUserTurns(grid(['done [❯ not a turn ]']))).toEqual([]);
  });

  it('ignores the prompt the agent is still taking input in', () => {
    // Claude's own input row carries the pointer without the background.
    expect(findUserTurns(grid(['❯ Continue this run']))).toEqual([]);
    // Codex's composer: the same `›`, no background.
    expect(findUserTurns(grid(['› Ask Codex to do anything']))).toEqual([]);
  });
});

describe('bubblesFor', () => {
  it('draws turns on touching rows as one bubble, not one each that overlap', () => {
    // Codex draws each line of a multi-line send behind its own `›`, between
    // one pair of padding rows: three turns on touching rows. A bubble each
    // reaches past its rows by the inset, so their edges stacked into slivers.
    const turns = findUserTurns(
      grid([
        '[                ]',
        '[› Can you approve]',
        '[› for the new    ]',
        '[› Using computer ]',
        '[                ]',
        '',
        '• On it.',
      ]),
    );
    expect(turns).toHaveLength(3);
    expect(bubblesFor(turns.map((turn) => ({ row: turn.line, turn })))).toEqual([
      { row: 0, x: 0, height: 5 },
    ]);
  });

  it('keeps a bubble for each turn with output between them', () => {
    const turns = findUserTurns(grid(['[❯ first ]', '⏺ Done.', '[❯ second ]']));
    expect(bubblesFor(turns.map((turn) => ({ row: turn.line, turn })))).toEqual([
      { row: 0, x: 0, height: 1 },
      { row: 2, x: 0, height: 1 },
    ]);
  });
});
