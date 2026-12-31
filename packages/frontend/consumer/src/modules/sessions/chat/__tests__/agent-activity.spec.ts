// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { readCommandTail } from '../agent-activity';
import {
  readAgentActivity as readActivity,
  readAgentAsking,
  readAgentAtRest,
  readAgentFailure,
  readAgentPicker,
} from '../agent-screens';
import { tailLinesOf } from '../chat-text';
import { SessionChat } from '../session-chat';
import * as captured from './claude-screens';
import * as claude from './claude-working-screens';
import * as grok from './grok-screens';
import * as hermes from './hermes-screens';
import * as qwen from './qwen-screens';
import * as working from './working-screens';
import * as zcode from './zcode-screens';

const asksOnScreen = (rows: readonly string[], agent?: string) =>
  readAgentAsking(rows, agent) !== null;
const readAgentActivity = (rows: readonly string[]) => readActivity(rows, 'claude-code');

/** A Claude Code screen's foot while it works: output, the spinner, the prompt box under it. */
function screen(spinner: string): string[] {
  return [
    '● Deployed at 0x6Fc5…6de3, precompile call works through it.',
    '',
    spinner,
    '',
    '────────────────────────────────────────',
    '> ',
    '────────────────────────────────────────',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle)',
  ];
}

/** The spinner with a long todo list under it, as Claude Code draws it while it works through one. */
function screenWithTodos(spinner: string, todos: number): string[] {
  const list = Array.from({ length: todos }, (_, i) => `     ☐ Step ${i + 1} of the plan`);
  const [first = '', ...rest] = screen(spinner).slice(2);
  return ['● Working through the plan.', '', first, ...list, ...rest];
}

describe('readAgentActivity', () => {
  it("reads the word Claude Code picked and the counts beside it, so the chat says what the terminal's spinner says", () => {
    expect(
      readAgentActivity(
        screen('✻ Mustering… (4m 31s · ↓ 15.9k tokens · thinking some more with medium effort)'),
      ),
    ).toEqual({
      verb: 'Mustering',
      detail: '4m 31s · ↓ 15.9k tokens · thinking some more with medium effort',
    });
  });

  it('keeps a task’s own words and drops the interrupt hint, which means nothing in the chat', () => {
    expect(
      readAgentActivity(screen('✢ Running the tests… (12s · ↑ 1.2k tokens · esc to interrupt)')),
    ).toEqual({ verb: 'Running the tests', detail: '12s · ↑ 1.2k tokens' });
  });

  it('finds the spinner above a long todo list, so a multi-step turn keeps its line', () => {
    expect(
      readAgentActivity(screenWithTodos('✶ Implementing… (2m 3s · ↓ 4.1k tokens)', 14)),
    ).toEqual({ verb: 'Implementing', detail: '2m 3s · ↓ 4.1k tokens' });
  });

  it('reads a spinner line a narrow screen wrapped or cut short, so a phone shows it too', () => {
    expect(
      readAgentActivity([
        '✻ Mustering… (4m 31s · ↓ 15.9k tokens · thinking',
        'some more with medium effort)',
        '',
        '> ',
      ]),
    ).toEqual({
      verb: 'Mustering',
      detail: '4m 31s · ↓ 15.9k tokens · thinking some more with medium effort',
    });
    expect(
      readAgentActivity(['✻ Mustering… (4m 31s · ↓ 15.9k tok', '     ☐ Step 1 of the plan', '> ']),
    ).toEqual({
      verb: 'Mustering',
      detail: '4m 31s · ↓ 15.9k tok',
    });
  });

  it('reads nothing when Claude stopped under its spinner to ask, so a waiting agent is not shown working', () => {
    expect(
      readAgentActivity([
        '✻ Editing src/main.go… (18s · esc to interrupt)',
        '',
        'Do you want to proceed?',
        '❯ 1. Yes',
        '  2. No',
      ]),
    ).toBeNull();
    expect(
      readAgentActivity([
        '✻ Editing… (18s · ↓ 1k tokens)',
        ' Do you want to make this edit to src/app.ts?',
        ' ❯ 1. Yes',
      ]),
    ).toBeNull();
  });

  it('reads nothing off a settled screen or a line of output that only starts with a star, so a done turn is not shown working', () => {
    expect(readAgentActivity(screen('✻ Worked for 4m 31s'))).toBeNull();
    expect(readAgentActivity(screen('* Building… (see the log above)'))).toBeNull();
  });
});

describe('the running command’s tail', () => {
  it('reads the last lines a running command printed under its call, so the chat shows them before the result lands', () => {
    expect(readAgentActivity(captured.running)?.tail).toEqual({
      command: './build.sh',
      lines: [
        'building step 19 of 40: compiling module_19.ts',
        'building step 20 of 40: compiling module_20.ts',
        'building step 21 of 40: compiling module_21.ts',
      ],
    });
  });

  it('keeps the rows as a narrow screen wrapped them, a leading space of the output included', () => {
    expect(readAgentActivity(captured.runningNarrow)?.tail?.lines).toEqual([
      ' PASS',
      'src/modules/sessions/chat/__tests__/agent-activity-number-5.spec.ts',
      '(12 tests) 35ms',
    ]);
  });

  it('reads the running call, not a finished one above it, nor the tip under the spinner', () => {
    expect(readAgentActivity(captured.runningUnderDone)?.tail?.lines).toEqual([
      ' PASS',
      'src/modules/sessions/chat/__tests__/agent-activity-number-5.spec.ts',
      '(12 tests) 35ms',
    ]);
  });

  it('reads a command that printed nothing yet as running with no lines, so no “Running…” reaches the chat', () => {
    expect(readAgentActivity(captured.runningNoOutput)?.tail).toEqual({
      command: './test.sh',
      lines: [],
    });
  });

  it('reads no tail where the screen shows none: the fullscreen renderer, a finished turn, a stopped one', () => {
    const fullscreen = readAgentActivity(captured.fullscreenRunning);
    expect(fullscreen?.verb).toBe('Ideating');
    expect(fullscreen?.tail).toBeUndefined();
    expect(readAgentActivity(captured.done)).toBeNull();
    expect(readAgentActivity(captured.interrupted)).toBeNull();
    expect(readCommandTail(captured.done)).toBeNull();
  });

  it('cuts a long line at its front, so the tail holds the end a person reads', () => {
    const tail = readCommandTail(['● Bash(make)', `  ⎿  ${'x'.repeat(900)}`, '     (4s)']);
    expect(tail?.lines).toHaveLength(1);
    expect(Array.from(tail?.lines[0] ?? '')).toHaveLength(600);
    expect(tail?.lines[0]?.startsWith('…')).toBe(true);
  });
});

describe('the other agents’ working lines', () => {
  it('says the title of Codex’s last thought with its clock, at any width', () => {
    const titled = (rows: readonly string[]) =>
      rows.map((row) => row.replace('Working (', 'Checking the folder ('));
    expect(readActivity(titled(working.codexWide), 'codex')).toEqual({
      verb: 'Checking the folder',
      detail: '6s',
    });
    expect(readActivity(titled(working.codexNarrow), 'codex')).toEqual({
      verb: 'Checking the folder',
      detail: '3s',
    });
    expect(readActivity(['◦ Fixing it (1m 02s • esc to interrupt)'], 'codex')?.detail).toBe(
      '1m 02s',
    );
  });

  // Breaks if a phone, whose screen cuts the line inside the hint, shows no title.
  it('reads a Codex title whose line a narrow screen cut, and no bullet that only ends in one', () => {
    const read = (row: string) => readActivity([row], 'codex');
    expect(read('◦ Checking the folder first (0s • esc to …')).toEqual({
      verb: 'Checking the folder first',
      detail: '0s',
    });
    expect(read('◦ Checking every folder here first (1m 0…')).toEqual({
      verb: 'Checking every folder here first',
      detail: null,
    });
    expect(read('• Checked the folder (all of it, then so…')).toBeNull();
  });

  it('leaves out Codex’s bare "Working", which the turn’s header already says', () => {
    expect(readActivity(working.codexWide, 'codex')).toBeNull();
  });

  it('says nothing for a Codex turn that ended, though its answer quotes a working line', () => {
    expect(
      readActivity(
        ['• Checking it (8s • esc to interrupt)', '', '  Worked for 20s • 11:06 PM', '› '],
        'codex',
      ),
    ).toBeNull();
  });

  it('reads what Antigravity is doing, and nothing once its footer says it rests', () => {
    expect(readActivity(working.antigravity, 'antigravity')).toEqual({
      verb: 'Running command',
      detail: '3s',
    });
    expect(readActivity(['⣽ Generating...', '>', 'esc to cancel'], 'antigravity')).toEqual({
      verb: 'Generating',
      detail: null,
    });
    expect(
      readActivity(['⣽ Generating...', '>', '? for shortcuts      Gemini 4'], 'antigravity'),
    ).toBeNull();
  });

  it('reads what OpenCode’s running command printed for that command alone, wrapped or not', () => {
    const command = 'for i in $(seq 1 20); do echo line $i; sleep 1; done';
    const narrow = readActivity(working.opencodeNarrow, 'opencode');
    expect(narrow?.verb).toBeNull();
    expect(tailLinesOf(narrow?.tail, command)).toEqual(['line 2', 'line 3', 'line 4']);
    expect(tailLinesOf(narrow?.tail, 'ls')).toBeNull();
  });

  it('says why OpenCode is waiting to try again, off a footer whole, cut or wrapped', () => {
    const why = 'You exceeded your current quota, please check your plan and billing details';
    expect(
      readActivity([`   ⬝⬝⬝■■■⬝⬝ ${why}. [retrying in 4s atte`, `${' '.repeat(117)}s`], 'opencode'),
    ).toEqual({ verb: why, detail: 'retrying in 4s' });
    const wrapped = `   ⬝You■exceeded${why.slice('You exceeded'.length)}. [retrying`;
    expect(readActivity([wrapped, '    in 1s attempt #4]'], 'opencode')).toEqual({
      verb: why,
      detail: 'retrying in 1s',
    });
    const phone = [
      '   ⬝You⬝exceeded your current quota, pleas',
      '    your plan and billing details. [retryi',
      '    1s attempt #1]',
    ];
    expect(readActivity(phone, 'opencode')).toEqual({
      verb: 'You exceeded your current quota, pleas',
      detail: 'retrying in 1s',
    });
    expect(readActivity(['   ⬝⬝⬝■■■⬝⬝  esc interrupt'], 'opencode')).toBeNull();
  });

  // What breaks this: the column's words read as part of the command, which
  // then matches no call, or as lines the command printed.
  it('leaves out the column OpenCode draws beside the conversation on a wide screen', () => {
    expect(readActivity(working.opencodeWide, 'opencode')?.tail).toEqual({
      command: 'for i in $(seq 1 20); do echo line $i; sleep 1; done',
      lines: ['line 3', 'line 4', 'line 5'],
    });
  });

  // What breaks this: the space a wrapped row is joined with, compared as if
  // the command had it, which hides the output of any command with a long path.
  it('knows a command by its words where a narrow screen broke a path in two', () => {
    const tail = readActivity(working.opencodeBrokenPath, 'opencode')?.tail;
    const script = './packages/frontend/consumer/src/a-very-long-build-script.js';
    const command = `for i in $(seq 1 20); do echo line $i ${script}; sleep 1; done`;
    expect(tailLinesOf(tail, command)).toEqual([
      'src/a-very-long-build-script.js',
      'line 5 ./packages/frontend/consumer/',
      'src/a-very-long-build-script.js',
    ]);
  });

  it('ends on the mark of more where OpenCode cut the output, so old lines do not pass for the last', () => {
    expect(readActivity(working.opencodeCut, 'opencode')?.tail?.lines).toEqual([
      'line 9',
      'line 10',
      '…',
    ]);
  });

  it('reads a session whose agent it is not told, a guest’s, as Claude Code', () => {
    expect(readActivity(captured.running, undefined)?.verb).toBe('Doodling');
  });

  it('reads nothing off an OpenCode command that is done, or off another agent’s spinner', () => {
    expect(
      readActivity(['  ┃  $ mkdir -p two-dir', '  ┃', '  ┃  (no output)'], 'opencode'),
    ).toBeNull();
    expect(readActivity(['⠋ Building...'], 'claude-code')).toBeNull();
  });
});

describe('Claude Code 2.1.358’s screen', () => {
  it('says its word before there is anything to count, and nothing once it is at its prompt', () => {
    expect(readActivity(claude.thinking, 'claude-code')).toEqual({
      verb: 'Mustering',
      detail: null,
    });
    expect(readActivity(claude.thinkingNarrow, 'claude-code')?.verb).toBe('Topsy-turvying');
    expect(readActivity(claude.commandRunning, 'claude-code')?.verb).toBe('Deciphering');
    expect(readActivity(claude.stoppedAtOnce, 'claude-code')).toBeNull();
    // A line of output that reads like one, with nothing at work under it.
    expect(readActivity(['* Building…', ...claude.stoppedAtOnce], 'claude-code')).toBeNull();
  });

  it('says why it tries a request again, and when, wrapped or not', () => {
    expect(readActivity(claude.retrying, 'claude-code')).toEqual({
      verb: '429 This request would exceed your rate limit',
      detail: 'retrying in 5s · attempt 4/10',
    });
    expect(readActivity(claude.retryingNarrow, 'claude-code')).toEqual({
      verb: 'Rate limited',
      detail: 'retrying in 1s · attempt 3/10',
    });
    expect(readActivity(claude.retryingWithHint, 'claude-code')?.verb).toBe('529 Overloaded');
  });

  // What breaks this: a turn at work taken for one that is over, which would
  // end it in the chat and send what waits into the middle of it.
  it('is at rest only at its prompt: not at work, nor while it asks', () => {
    for (const rested of [claude.stoppedAtOnce, claude.stoppedNarrow, claude.stoppedMidCommand]) {
      expect(readAgentAtRest(rested, 'claude-code'), rested.join('\n')).toBe(true);
    }
    for (const busy of [
      claude.thinking,
      claude.thinkingNarrow,
      claude.commandRunning,
      claude.asking,
      claude.retrying,
      claude.retryingNarrow,
    ]) {
      expect(readAgentAtRest(busy, 'claude-code'), busy.join('\n')).toBe(false);
    }
    expect(readAgentAtRest(claude.stoppedAtOnce, 'codex')).toBe(false);
  });

  // What breaks this: "This turn was cut off" over a permission that a draft in
  // the terminal holds back.
  it('is not back at its prompt while a draft holds its question back', () => {
    const rows = [
      ' Do you want to proceed?',
      '   1. Yes',
      '   2. No',
      '',
      '  Send or clear your message to answer · ctrl+s to stash',
      '─'.repeat(60),
      '❯ half a thought',
      '─'.repeat(60),
      '  ⏸ manual mode on',
    ];
    // The notice it draws for a plan, wrapped as a phone's width does.
    const plan = [
      '● Updated plan',
      'Claude has a question for you. It',
      'shows once you send or clear what',
      "you're typing.",
      '─'.repeat(36),
      '❯ x0',
      '─'.repeat(36),
      '  ⏸ plan mode on',
    ];
    const narrower = [
      'Claude has a question for you.',
      'It shows once you send or clear',
      "what you're typing.",
      '      ◐ medium · /effort',
      ...plan.slice(4),
    ];
    for (const held of [rows, plan, narrower]) {
      expect(readAgentAsking(held, 'claude-code')).toBe('held');
      expect(readAgentAtRest(held, 'claude-code')).toBe(false);
    }
  });

  // What breaks this: a turn drawn as over while Claude Code thinks, on a
  // phone's width, where the footer is cut before "esc to interrupt".
  it('is not back at its prompt with a spinner line right over a narrow box', () => {
    const narrow = (over: string) => [
      '❯ Fix it',
      '',
      over,
      '',
      '─'.repeat(36),
      '❯ ',
      '─'.repeat(36),
      '  ⏵⏵ bypass permissions on · esc …',
    ];
    expect(readAgentAtRest(narrow('✻ Mustering…'), 'claude-code')).toBe(false);
    expect(readAgentAtRest(narrow('● Fixed.'), 'claude-code')).toBe(true);
  });

  it('knows a screen that takes the next key for an answer', () => {
    expect(asksOnScreen(claude.asking)).toBe(true);
    expect(
      asksOnScreen([
        '  Do you want to use this API key?',
        '  ❯ No (recommended)',
        '  enter to confirm · esc to cancel',
        '',
      ]),
    ).toBe(true);
    expect(asksOnScreen(claude.stoppedAtOnce)).toBe(false);
    expect(asksOnScreen(claude.thinking)).toBe(false);
  });
});

describe('Grok', () => {
  it('says what it does, and why and when it tries a request again', () => {
    expect(readActivity(grok.working, 'grok')).toEqual({ verb: 'Count to fourteen', detail: null });
    expect(readActivity(grok.thinkingNarrow, 'grok')?.verb).toBe('Waiting for respon');
    expect(readActivity(grok.retrying, 'grok')).toEqual({
      verb: 'Server error (529)',
      detail: 'retrying · attempt 2',
    });
    expect(readActivity(grok.retryingNarrow, 'grok')?.verb).toBe('Server error (529)');
    expect(readActivity(grok.command, 'grok')).toBeNull();
    expect(readActivity(grok.stopped, 'grok')).toBeNull();
  });

  it('is at rest at its prompt, with a message put back in it too', () => {
    for (const rested of [grok.stopped, grok.putBack]) {
      expect(readAgentAtRest(rested, 'grok'), rested.join('\n')).toBe(true);
    }
    for (const busy of [
      grok.working,
      grok.thinkingNarrow,
      grok.retrying,
      grok.command,
      grok.question,
    ]) {
      expect(readAgentAtRest(busy, 'grok'), busy.join('\n')).toBe(false);
    }
  });

  // What breaks this: a message typed into Grok's permission, whose Enter
  // allowed the write and lost the message.
  it('asks at a permission and at a question, and not at its prompt', () => {
    for (const asks of [
      grok.command,
      grok.commandNarrow,
      grok.newFile,
      grok.editNarrow,
      grok.question,
    ]) {
      expect(asksOnScreen(asks, 'grok'), asks.join('\n')).toBe(true);
    }
    for (const other of [grok.start, grok.working, grok.stopped, grok.putBack]) {
      expect(asksOnScreen(other, 'grok'), other.join('\n')).toBe(false);
    }
  });
});

it('is not at rest on a screen with no prompt', () => {
  expect(readAgentAtRest(['  Sign in to Grok', '  Open this link'], 'grok')).toBe(false);
  // A rule over anything but a prompt is not Qwen Code's box.
  expect(readAgentAtRest(['─'.repeat(40), '  Sign in to go on'], 'qwen')).toBe(false);
});

// What breaks this: a question quoted in a reply, or one long answered, held
// for one the agent asks now, and with it every message.
it('reads a question on the last rows alone, and none of an agent it does not know', () => {
  const footer = '   Esc to cancel · Tab to amend';
  expect(asksOnScreen([footer, '', '', '', '', ''])).toBe(true);
  expect(asksOnScreen([footer, 'one', 'two', 'three', 'four'])).toBe(false);
  expect(asksOnScreen([footer], 'hermes')).toBe(false);
  expect(asksOnScreen([footer], 'toString')).toBe(false);
});

describe('Hermes', () => {
  // What breaks this: a call named twice, on its own line and in the activity.
  it('says what it does in its own words, and leaves a call to the call', () => {
    expect(readActivity(hermes.compacting, 'hermes')?.verb).toBe('Compressing context...');
    for (const busy of [hermes.working, hermes.workingNarrow, hermes.draftedNarrow]) {
      expect(readActivity(busy, 'hermes')).toEqual({ verb: null, detail: null });
    }
    const retrying = ['── ⠸ ⏳ waiting on provider — retrying in 3s (attempt 1/3) · 2s ──── run ─'];
    expect(readActivity(retrying, 'hermes')).toEqual({
      verb: 'waiting on provider — retrying in 3s (attempt 1/3)',
      detail: '2s',
    });
    expect(readActivity(hermes.stopped, 'hermes')).toBeNull();
  });

  // What breaks this: a Stop at its prompt, which quits it, taken for one in a turn.
  it('rests at its prompt, and not while it works or asks', () => {
    for (const rested of [hermes.stopped, hermes.stoppedNarrow]) {
      expect(readAgentAtRest(rested, 'hermes')).toBe(true);
    }
    const { working: busy, workingNarrow, draftedNarrow, compacting, command, question } = hermes;
    for (const rows of [busy, workingNarrow, draftedNarrow, compacting, command, question]) {
      expect(readAgentAtRest(rows, 'hermes'), rows.join('\n')).toBe(false);
    }
    // Its rule scrolled away by a long draft: the prompt's own mark still says it works.
    expect(readAgentAtRest(['☤ and one more thing'], 'hermes')).toBe(false);
    const menu = ['  ↑↓ navigate  ENTER/SPACE select  ESC cancel', '❯ '];
    expect(readAgentAtRest(menu, 'hermes')).toBe(false);
  });

  it('asks while its panel stands over the prompt, and not once a reply quotes one', () => {
    const { command, commandNarrow, question, questionNarrow, ownWords } = hermes;
    for (const rows of [command, commandNarrow, question, questionNarrow, ownWords]) {
      expect(asksOnScreen(rows, 'hermes'), rows.join('\n')).toBe(true);
    }
    expect(asksOnScreen(['  ↑↓ navigate  ENTER/SPACE select  ESC cancel'], 'hermes')).toBe(true);
    for (const [hint, under] of [
      [
        '  type 1/2/3, or ↑/↓ to select, Enter to confirm  (119s)',
        '⚠ type 1/2/3, or use ↑/↓ then Enter',
      ],
      ['  password hidden · Enter to skip', '🔐 '],
      ['  secret hidden · Enter to skip', '🔑 '],
      ['  shown as you type · Enter to send', '✎ '],
      ['  type the value, Enter for the default', '⚙ '],
      ['  Enter to open in browser', '? '],
    ] as const) {
      expect(asksOnScreen([hint, under], 'hermes'), hint).toBe(true);
    }
    const quoted = ['  ↑/↓ to select, Enter to confirm  (9s)', 'is its hint.', ...hermes.stopped];
    for (const rows of [quoted, hermes.working, hermes.stoppedNarrow]) {
      expect(asksOnScreen(rows, 'hermes')).toBe(false);
    }
  });
});

describe('ZCode', () => {
  it('is at work while Escape stops it', () => {
    expect(readActivity(zcode.working, 'zcode')).toEqual({ verb: null, detail: null });
    expect(readActivity(zcode.stopped, 'zcode')).toBeNull();
  });

  // What breaks this: an answer typed from its start into a question that is
  // half answered, or one sent with words its field does not hold.
  it('says how its question stands, and what its field holds on every row', () => {
    const { typing, question } = zcode;
    const read = (rows: readonly string[]) => readAgentPicker(rows, 'zcode');
    const opened = { edge: 'Question 1/2: Database', full: false, field: null, begun: false };
    expect(read(question)).toMatchObject({ ...opened, onOption: 1, width: 94 });
    const moved = question.map((row) =>
      row.replace('> (*)', '  ( )').replace('  ( ) SQLite', '> (*) SQLite'),
    );
    expect(read(moved)).toMatchObject({ ...opened, onOption: 2 });
    expect(read(typing)).toMatchObject({ field: [''], begun: true });
    const at = typing.findIndex((row) => row.includes('Other:'));
    const row = (said: string) => ` │ ${said.padEnd(40)} │`;
    const words = [row('Other: a longer answer that goes'), row('on')];
    const longer = [...typing.slice(0, at), ...words, ...typing.slice(at + 1)];
    expect(read(longer)?.field).toEqual(['a longer answer that goes', 'on']);

    const redrawn = (from: string, to: string) => question.map((line) => line.replace(from, to));
    // Its top edge is shorter by the characters that take two cells.
    expect(read(redrawn('Database──', '数据库────'))?.width).toBe(94);
    expect(read(redrawn('Question 1/2', 'Question 2/2'))?.begun).toBe(true);
    expect(read(redrawn('Question 1/2: Database', 'Review answers'))?.begun).toBe(true);
    expect(read(redrawn('> (*) Postgres', '> [ ] Postgres'))?.begun).toBe(false);
    expect(read(redrawn('> (*) Postgres', '> [x] Postgres'))?.begun).toBe(true);
    // Ticked, with the cursor moved on.
    expect(read(redrawn('  ( ) SQLite', '  [x] SQLite'))?.begun).toBe(true);
    expect(read(zcode.crowded)).toMatchObject({ ...opened, full: true, width: 36 });
    // Letters of the row under the hint, in its spaces.
    expect(read(zcode.crowdedWords)).toMatchObject({
      full: true,
      field: ['a longer answer of my own,', 'which goes on for a while, a longer'],
    });
    expect(read(zcode.working)).toBeNull();
    // Another agent's table, on a guest's share, is no picker.
    const table = ['┌──────────┬──────┐', '│ [x] Auth │ done │', '└──────────┴──────┘'];
    expect(readAgentPicker(table, undefined)).toBeNull();
    expect(read([...table, ...question])).toMatchObject(opened);
    expect(readAgentPicker(typing, 'codex')).toBeNull();
    // On a guest's share, which does not name its agent.
    expect(readAgentPicker(typing, undefined)?.field).toEqual(['']);
  });

  // What breaks this: a message typed into its approval, whose Enter answers it.
  it('asks while a dialog stands in place of its prompt', () => {
    const { command, commandNarrow, question, typing } = zcode;
    for (const rows of [command, commandNarrow, question, typing]) {
      expect(asksOnScreen(rows, 'zcode'), rows.join('\n')).toBe(true);
    }
    expect(asksOnScreen(zcode.working, 'zcode')).toBe(false);
    expect(asksOnScreen(zcode.stopped, 'zcode')).toBe(false);
  });
});

describe('Qwen Code', () => {
  it('shows what a command printed so far, wrapped or not', () => {
    expect(readActivity(qwen.printing, 'qwen')).toEqual({
      verb: null,
      detail: null,
      tail: {
        command: 'for i in $(seq 1 14); do echo "step $i"; sleep 1; done',
        lines: ['step 5', 'step 6', 'step 7'],
      },
    });
    expect(readActivity(qwen.printingNarrow, 'qwen')?.tail).toEqual({
      command: 'for i in $(seq 1 14); do echo "step $i"; sleep 1; done',
      lines: ['step 3', 'step 4', 'step 5'],
    });
  });

  it('says why it tries a request again, and when, wrapped or not', () => {
    for (const retrying of [qwen.retrying, qwen.retryingNarrow]) {
      expect(readActivity(retrying, 'qwen')).toEqual({
        verb: 'HTTP 429: This request would exceed your rate limit',
        detail: expect.stringMatching(/^retrying in \ds · attempt \d\/7$/),
      });
    }
  });

  it('is at rest at its prompt, and says why its last turn failed', () => {
    for (const rested of [qwen.putBack, qwen.refused, qwen.failed, qwen.failedNarrow]) {
      expect(readAgentAtRest(rested, 'qwen'), rested.join('\n')).toBe(true);
    }
    for (const busy of [
      qwen.printing,
      qwen.thinking,
      qwen.retrying,
      qwen.retryingNarrow,
      qwen.command,
      qwen.question,
    ]) {
      expect(readAgentAtRest(busy, 'qwen'), busy.join('\n')).toBe(false);
    }
    // A line that quotes the prompt is not the box, and a screen without one is not at rest.
    expect(readAgentAtRest(['  > run it', '  Working on it'], 'qwen')).toBe(false);
    expect(readAgentFailure(['  > run it', '  ✕ [API Error: 401 no]', '  > '], 'qwen')).toBeNull();
    expect(readAgentFailure(qwen.failed, 'qwen')).toBe('400 This model does not take images.');
    expect(readAgentFailure(qwen.failedNarrow, 'qwen')).toBe(
      '400 This model does not take images.',
    );
    const fullAccess = qwen.failed.map((row) => row.replace(/>(?= {3}Type your message)/, '*'));
    expect(fullAccess).not.toEqual(qwen.failed);
    expect(readAgentFailure(fullAccess, 'qwen')).toBe('400 This model does not take images.');
    // The one that failed is above the turn the person sent since.
    expect(readAgentFailure(qwen.refused, 'qwen')).toBeNull();
    // The error on it is the turn before's: this one was stopped as it retried.
    expect(readAgentAtRest(qwen.stoppedUnderFailure, 'qwen')).toBe(true);
    expect(readAgentFailure(qwen.stoppedUnderFailure, 'qwen')).toBeNull();
  });

  // What breaks this: a turn tried again in the terminal still said to have
  // failed while it runs, its working line having no phrase, and a message
  // typed into it.
  it('takes a failed turn for one at work again once it runs, with or without a phrase', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    const read = (screen: readonly string[]) => {
      chat.setAtRest(readAgentAtRest(screen, 'qwen'), readAgentFailure(screen, 'qwen'));
      chat.setActivity(readActivity(screen, 'qwen'));
    };
    const sent = { type: 'user', uuid: 'u1', message: { role: 'user', content: 'bad' } };
    chat.apply({ reset: true, entries: [JSON.stringify(sent)] });
    read(qwen.failed);
    vi.advanceTimersByTime(3000);
    expect(chat.snapshot().turns).toMatchObject([{ working: false }]);
    read(qwen.thinking);
    expect(chat.snapshot()).toMatchObject({ activity: { verb: null }, turns: [{ working: true }] });
    chat.post('Another');
    expect(typed).toEqual([]);
    vi.useRealTimers();
  });

  it('asks at a permission and at a question, and not while it works or rests', () => {
    for (const asks of [qwen.command, qwen.commandNarrow, qwen.newFile, qwen.tall, qwen.question]) {
      expect(asksOnScreen(asks, 'qwen'), asks.join('\n')).toBe(true);
    }
    for (const other of [qwen.printing, qwen.thinking, qwen.retrying, qwen.putBack, qwen.failed]) {
      expect(asksOnScreen(other, 'qwen'), other.join('\n')).toBe(false);
    }
  });
});
