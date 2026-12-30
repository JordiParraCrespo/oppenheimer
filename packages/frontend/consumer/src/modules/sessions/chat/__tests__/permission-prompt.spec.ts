// @vitest-environment node
import {
  type PermissionPromptSpec,
  permissionChoiceKeys,
  permissionPromptOf,
} from '@oppenheimer/shared/sessions';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { permissionChoices } from '../permission-choices';
import { pendingPermission, readPermissionPrompt, riskyCommand } from '../permission-prompt';
import { SessionChat } from '../session-chat';
import * as grokScreens from './grok-screens';
import * as hermesScreens from './hermes-screens';
import * as qwenScreens from './qwen-screens';
import * as zcodeScreens from './zcode-screens';

/**
 * The permission dialog read off the bottom of the screen, and the call it
 * waits on read off the transcript. The Claude Code screens are
 * `tmux capture-pane -p` of Claude Code 2.1.331 asking in default permission
 * mode (the working directory shortened); the Codex one is drawn from its
 * TUI's source (`approval_overlay.rs`), the narrow one captured from 0.180.0.
 * Antigravity's are 1.6.4's and OpenCode's 1.19.6's, captured the same way.
 */

function specOf(agent: string): PermissionPromptSpec {
  const spec = permissionPromptOf(agent);
  if (!spec) throw new Error(`${agent} reads a permission dialog`);
  return spec;
}
const claude = specOf('claude-code');
const codex = specOf('codex');
const antigravity = specOf('antigravity');
const openCode = specOf('opencode');
const grok = specOf('grok');
const qwen = specOf('qwen');
const zcode = specOf('zcode');
const hermes = specOf('hermes');

const RULE = '─'.repeat(110);
const DOTS = '╌'.repeat(110);

const BASH = [
  '❯ Run exactly this with the Bash tool: mkdir -p out && date > out/now.txt',
  '',
  '  Creating out directory and writing current date to file',
  '  ⎿  $ mkdir -p out && date > out/now.txt',
  '',
  RULE,
  ' Bash command',
  '',
  ' Tip: auto mode handles these prompts for you — choose "switch to auto mode" below',
  '',
  ' Create out directory and write current date to file',
  DOTS,
  ' mkdir -p out && date > out/now.txt',
  DOTS,
  ' Do you want to proceed?',
  ' ❯ 1. Yes',
  "   2. Yes, and don't ask again for mkdir -p out and date commands in",
  '      /home/runner/trial',
  '   3. Yes, and switch to auto mode · auto mode handles these prompts for you',
  '   4. No',
  '',
  ' Esc to cancel · Tab to amend',
];

const WRITE = [
  '● Write(notes.md)',
  '',
  RULE,
  ' Create file',
  ' notes.md',
  DOTS,
  '  1 # Notes',
  '  2 first',
  DOTS,
  ' Do you want to create notes.md?',
  ' ❯ 1. Yes',
  '   2. Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session',
  '      (shift+tab)',
  '   3. No',
  '',
  ' Esc to cancel · Tab to amend',
];

const FETCH = [
  RULE,
  ' Fetch · from the web-fetch agent',
  ' Claude wants to fetch content from example.com',
  DOTS,
  ' url: https://example.com/',
  ' prompt: What is the exact text of the HTML <title> element?',
  DOTS,
  ' Do you want to allow Claude to fetch this content?',
  ' ❯ 1. Yes',
  "   2. Yes, and don't ask again for example.com",
  '   3. No, and tell Claude what to do differently (esc)',
];

const CODEX = [
  '• Ran git status',
  '',
  '  Would you like to run the following command?',
  '',
  '  Reason: push the branch',
  '',
  '  $ git push --force origin main',
  '',
  '› 1. Yes, proceed (y)',
  "  2. Yes, and don't ask again for commands that start with `git push` (p)",
  '  3. No, and tell Codex what to do differently (esc)',
  '',
  '  Press enter to confirm or esc to cancel',
];

const CODEX_NARROW = [
  '    ▸ Running touch /etc/oc-probe',
  '',
  '  Would you like to run the following',
  '  command?',
  '',
  '  Environment: local',
  '',
  '  Reason: Create a probe file in /etc?',
  '',
  '  $ touch /etc/oc-probe',
  '',
  '› 1. Yes, proceed (y)',
  "  2. Yes, and don't ask again for commands",
  '     that start with `touch /etc/oc-probe`',
  '     (p)',
  '  3. No, and tell Codex what to do',
  '     differently (esc)',
  '',
  '  Press enter to confirm or esc to cancel',
];

const AGY_NARROW = [
  '● Ran (node -e "re...) (ctrl+o to expand)',
  '',
  'Command',
  '─'.repeat(44),
  '',
  'Requesting permission for:',
  '   node -e "require(\'./src/missing\')"',
  '',
  'Run this command?',
  '> 1. Yes, run command',
  '  2. Yes, and always allow in this',
  'conversation for commands that start with',
  "'node -e \"require('./src/missing')\"'",
  '  3. Yes, and always allow for commands that',
  "start with 'node -e",
  "\"require('./src/missing')\"' (Persist to",
  'settings.json)',
  '  4. No, cancel',
  '',
  '  ↑/↓ Navigate · tab Amend · ctrl+g edit/exp',
  'esc to cancel   ⚑ 1 needs you · alt+[ agents',
];

const AGY_AMENDING = [
  'Command',
  RULE,
  '',
  'Requesting permission for:',
  '   rm -rf build',
  '',
  'Run this command?',
  '> 1. Yes, and tell Antigravity CLI what to do next',
  '    > but keep the logs',
  "  2. Yes, and always allow in this conversation for commands that start with 'rm'",
  "  3. Yes, and always allow for commands that start with 'rm' (Persist to settings.json)",
  '  4. No, cancel',
  '',
  '  enter Submit',
];

const AGY_FILE = [
  'File access',
  RULE,
  '',
  'Read: /etc/hostname',
  'Reason: outside workspace',
  '',
  'Allow access to this file?',
  '> 1. Yes, allow access',
  '  2. Yes, and always allow non-workspace access',
  '  3. No, deny access',
  '',
  '  ↑/↓ Navigate',
  'esc to cancel                     Gemini 4 Neon · high · ⚑ 1 needs you · alt+[ agents',
];

/** OpenCode at 170 columns: its dialog ends where the column on the right starts. */
const wide = (left: string, right = '') => left.padEnd(127) + right;
const OPENCODE_WIDE = [
  wide('     $ touch oc-probe', 'LSPs are disabled'),
  '',
  wide('  ┃'),
  wide('  ┃  △ Permission required'),
  wide('  ┃    # Shell command'),
  wide('  ┃'),
  wide('  ┃  $ touch oc-probe'),
  wide('  ┃'),
  wide('  ┃', '/tmp/lab/oc-work:master'),
  wide(
    `  ┃   Allow once   Allow always   Reject${' '.repeat(41)}ctrl+f fullscreen  ⇆ select  enter confirm`,
  ),
  wide('  ┃', '• OpenCode 1.19.6'),
];

const OPENCODE_ALWAYS = [
  '     ▣  Build · m',
  '',
  '  ┃',
  '  ┃  △ Always allow',
  '  ┃',
  '  ┃  This will allow the following',
  '  ┃  patterns until OpenCode is',
  '  ┃  restarted',
  '  ┃',
  '  ┃  - touch *',
  '  ┃',
  '  ┃',
  '  ┃   Confirm   Cancel',
  '  ┃',
  '  ┃  ⇆ select  enter confirm',
  '  ┃',
];

const OPENCODE_REJECT = [
  '     ▣  Build · m',
  '',
  '  ┃',
  '  ┃  △ Reject permission',
  '  ┃',
  '  ┃  Tell OpenCode what to do differently',
  '  ┃',
  `  ┃${' '.repeat(87)}enter confirm  esc cancel`,
  '  ┃',
  '',
];

/** The colour behind each character, the option at `label` on the one the cursor has. */
const lit = (screen: string[], label: string) => (row: number, column: number) => {
  const at = screen[row]?.indexOf(label) ?? -1;
  return at >= 0 && column >= at - 1 && column <= at + label.length ? 215 : 234;
};

describe('readPermissionPrompt', () => {
  // What breaks this: the card never shows for the dialog Claude Code draws
  // most, or a digit lands on "switch to auto mode" when the person meant No.
  it("reads Claude Code's Bash dialog: what it asks, each option's kind, and that a note opens in place", () => {
    const prompt = readPermissionPrompt(claude, BASH);
    expect(prompt).toMatchObject({
      title: 'Do you want to proceed?',
      head: 'Bash command',
      detail: [
        'Create out directory and write current date to file',
        'mkdir -p out && date > out/now.txt',
      ],
      cursor: 0,
      amendKey: '\t',
    });
    expect(prompt?.options.map(({ kind, label }) => [kind, label])).toEqual([
      ['once', 'Yes'],
      [
        'always',
        "Yes, and don't ask again for mkdir -p out and date commands in /home/runner/trial",
      ],
      ['mode', 'Yes, and switch to auto mode · auto mode handles these prompts for you'],
      ['deny', 'No'],
    ]);
  });

  it('joins a label Claude Code wrapped and drops the key it names, for an edit or a write', () => {
    const prompt = readPermissionPrompt(claude, WRITE);
    expect(prompt?.head).toBe('Create file');
    expect(prompt?.options[1]).toEqual({
      label:
        'Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session',
      kind: 'always',
      index: 1,
      key: null,
    });
  });

  // What breaks this: Tab typed into a dialog that takes no note, which
  // moves its cursor instead and leaves the person's words nowhere.
  it('takes no note in place where the footer does not offer one (a fetch)', () => {
    const prompt = readPermissionPrompt(claude, FETCH);
    expect(prompt?.amendKey).toBeNull();
    expect(prompt?.options.map((option) => option.kind)).toEqual(['once', 'always', 'deny']);
  });

  it('follows the cursor where the person moved it in the terminal', () => {
    const moved = BASH.map((row) =>
      row === ' ❯ 1. Yes' ? '   1. Yes' : row === '   4. No' ? ' ❯ 4. No' : row,
    );
    expect(readPermissionPrompt(claude, moved)?.cursor).toBe(3);
  });

  it("reads Codex's dialog, whose command is under its question, with the letter each option is bound to", () => {
    const prompt = readPermissionPrompt(codex, CODEX);
    expect(prompt?.title).toBe('Would you like to run the following command?');
    expect(prompt?.detail).toEqual(['Reason: push the branch', '$ git push --force origin main']);
    expect(prompt?.options.map(({ kind, key }) => [kind, key])).toEqual([
      ['once', 'y'],
      ['always', 'p'],
      ['deny', 'n'],
    ]);
  });

  // What breaks this: a phone, where the question takes two rows, says only
  // that Codex waits.
  it("reads Codex's question when it wrapped", () => {
    const prompt = readPermissionPrompt(codex, CODEX_NARROW);
    expect(prompt?.title).toBe('Would you like to run the following command?');
    expect(prompt?.detail).toEqual([
      'Environment: local',
      'Reason: Create a probe file in /etc?',
      '$ touch /etc/oc-probe',
    ]);
    expect(prompt?.options.map((option) => option.key)).toEqual(['y', 'p', 'n']);
  });

  // What breaks this: a label that goes on at the screen's edge ends the
  // list, so the last option read is not No and the card never shows.
  it("reads Antigravity's command dialog, its labels wrapped to the screen's edge", () => {
    expect(readPermissionPrompt(antigravity, AGY_NARROW)).toMatchObject({
      title: 'Run this command?',
      head: 'Command',
      detail: ['node -e "require(\'./src/missing\')"'],
      cursor: 0,
      amendKey: '\t',
      options: [
        { kind: 'once', label: 'Yes, run command' },
        {
          kind: 'always',
          label:
            "Yes, and always allow in this conversation for commands that start with 'node -e \"require('./src/missing')\"'",
        },
        { kind: 'always' },
        { kind: 'deny', label: 'No, cancel' },
      ],
    });
  });

  // What breaks this: a refusal with a note walks to No, the dialog grows by
  // two options, and the card takes it for a new one that waits for an answer.
  it('is one Antigravity dialog wherever its cursor is', () => {
    const first = readPermissionPrompt(antigravity, AGY_NARROW);
    const redrawn: Record<string, string[]> = {
      '> 1. Yes, run command': ['  1. Yes, run command'],
      '  4. No, cancel': [
        '> 4. No, cancel',
        "  5. No, and always deny for commands that start with 'node' in this conversation",
        "  6. No, and always deny for commands that start with 'node' (Persist to settings.json)",
      ],
    };
    const onNo = AGY_NARROW.flatMap((row) => redrawn[row] ?? [row]);
    const moved = readPermissionPrompt(antigravity, onNo);
    expect(moved?.cursor).toBe(3);
    expect(moved?.id).toBe(first?.id);
  });

  it("reads Antigravity's file dialog, which takes no note", () => {
    const prompt = readPermissionPrompt(antigravity, AGY_FILE);
    expect(prompt).toMatchObject({
      head: 'File access',
      detail: ['Read: /etc/hostname', 'Reason: outside workspace'],
      amendKey: null,
    });
    expect(prompt?.options.map((option) => option.kind)).toEqual(['once', 'always', 'deny']);
  });

  // What breaks this: a digit typed into the words a person is writing there.
  it('answers nothing while a field is open on one of its options in the terminal', () => {
    expect(readPermissionPrompt(antigravity, AGY_AMENDING)).toBeNull();
  });

  it("reads OpenCode's row of options, without the column beside it", () => {
    const prompt = readPermissionPrompt(openCode, OPENCODE_WIDE, lit(OPENCODE_WIDE, 'Allow once'));
    expect(prompt).toMatchObject({
      title: 'Permission required',
      detail: ['# Shell command', '$ touch oc-probe'],
      across: true,
      step: false,
      cursor: 0,
    });
    expect(prompt?.options.map(({ kind, label }) => [kind, label])).toEqual([
      ['once', 'Allow once'],
      ['always', 'Allow always'],
      ['deny', 'Reject'],
    ]);
  });

  // What breaks this: an answer walked from the wrong option, so Allow once
  // takes the one the person left the cursor on.
  it("finds OpenCode's cursor by the colour behind an option", () => {
    const at = (label: string) =>
      readPermissionPrompt(openCode, OPENCODE_WIDE, lit(OPENCODE_WIDE, label))?.cursor;
    expect([at('Allow once'), at('Allow always'), at('Reject')]).toEqual([0, 1, 2]);
  });

  // What breaks this: a theme that paints every option reads as the first one
  // under the cursor, and Allow once refuses, or lets the wrong one through.
  it('finds it in a theme that paints every option, and answers nothing where it cannot', () => {
    const columns = ['Allow once', 'Allow always', 'Reject'].map((label) => {
      const from = OPENCODE_WIDE.find((row) => row.includes(label))?.indexOf(label) ?? -1;
      return { label, from, to: from + label.length };
    });
    const painted = (cursor: string | null) => (_row: number, column: number) => {
      const option = columns.find(({ from, to }) => column >= from && column < to);
      if (!option) return 234;
      return option.label === cursor ? 215 : 236;
    };
    expect(readPermissionPrompt(openCode, OPENCODE_WIDE, painted('Reject'))?.cursor).toBe(2);
    expect(readPermissionPrompt(openCode, OPENCODE_WIDE, painted(null))).toBeNull();
    expect(readPermissionPrompt(openCode, OPENCODE_WIDE)).toBeNull();
  });

  // What breaks this: a command that quotes the dialog's title hides its own
  // first lines from the card.
  it("keeps the whole of a command that says the dialog's title", () => {
    const quoting = OPENCODE_WIDE.flatMap((row) =>
      row.includes('┃  $ touch')
        ? [wide('  ┃  $ rm -rf ~/work'), wide('  ┃  △ Permission required'), wide('  ┃  $ ls')]
        : [row],
    );
    const prompt = readPermissionPrompt(openCode, quoting, lit(quoting, 'Allow once'));
    expect(prompt?.detail).toContain('$ rm -rf ~/work');
  });

  it('reads the dialogs a choice in OpenCode opens as steps of their own', () => {
    expect(
      readPermissionPrompt(openCode, OPENCODE_ALWAYS, lit(OPENCODE_ALWAYS, 'Confirm')),
    ).toMatchObject({
      title: 'Always allow',
      detail: [
        'This will allow the following',
        'patterns until OpenCode is',
        'restarted',
        '- touch *',
      ],
      step: true,
      options: [{ kind: 'always' }, { kind: 'back', key: '\u001b' }],
    });
    expect(readPermissionPrompt(openCode, OPENCODE_REJECT)).toMatchObject({
      title: 'Reject permission',
      step: true,
      amendKey: '',
      options: [
        { kind: 'deny', key: '\r' },
        { kind: 'back', key: '\u001b' },
      ],
    });
  });

  // What breaks this: Enter typed into OpenCode's prompt, for a dialog that
  // is only quoted in its reply.
  it('is nothing for an OpenCode dialog with the prompt under it', () => {
    const composer = ['', '  ┃', '  ┃  Build · m fake', '  ╹▀▀▀▀▀▀▀▀', '   /tmp  ctrl+p commands'];
    for (const screen of [OPENCODE_WIDE, OPENCODE_ALWAYS, OPENCODE_REJECT]) {
      const quoted = [...screen, ...composer];
      expect(readPermissionPrompt(openCode, quoted, lit(quoted, 'Allow once'))).toBeNull();
    }
  });

  // What breaks this: a numbered Yes / No in the agent's reply, a question
  // of its own, or another agent's dialog answered as if it were this one.
  it('is nothing for a numbered list that is not a dialog the agent spec knows', () => {
    expect(
      readPermissionPrompt(claude, [
        '● Two ways to go:',
        '  1. Yes, rewrite it',
        '  2. No, patch it',
      ]),
    ).toBeNull();
    expect(readPermissionPrompt(codex, BASH)).toBeNull();
    expect(
      readPermissionPrompt(claude, [
        ' Do you want to proceed?',
        ' ❯ 1. Yes',
        '   2. Maybe later',
        '   3. No',
      ]),
    ).toBeNull();
  });

  it('keeps its id while it stays on screen and takes another for the next dialog', () => {
    const first = readPermissionPrompt(claude, BASH);
    expect(readPermissionPrompt(claude, ['● done', ...BASH])?.id).toBe(first?.id);
    expect(readPermissionPrompt(claude, WRITE)?.id).not.toBe(first?.id);
  });
});

const user = (uuid: string, content: unknown) => ({
  type: 'user',
  uuid,
  timestamp: '2026-11-24T00:26:00.000Z',
  message: { role: 'user', content },
});
const assistant = (uuid: string, content: unknown[]) => ({
  type: 'assistant',
  uuid,
  timestamp: '2026-11-24T00:26:05.000Z',
  message: { role: 'assistant', model: 'claude-opus-5-5', content },
});
const bash = {
  type: 'tool_use',
  id: 'toolu_1',
  name: 'Bash',
  input: {
    command: 'mkdir -p out && date > out/now.txt',
    description: 'Create out directory and write current date to file',
  },
};

function chatWith(entries: unknown[]): SessionChat {
  const chat = new SessionChat();
  chat.apply({ reset: true, entries: entries.map((entry) => JSON.stringify(entry)) });
  return chat;
}

describe('pendingPermission', () => {
  // What breaks this: the card shows the dialog's screen text where the
  // transcript has the command and its description, or asks about a call
  // that already ran.
  it('is the dialog on screen with the call it asks about: the last one with no result', () => {
    const chat = chatWith([user('u1', 'Make the folder'), assistant('a1', [bash])]);
    const prompt = readPermissionPrompt(claude, BASH);
    const pending = pendingPermission(chat.snapshot().turns.at(-1), prompt);
    expect(pending?.prompt).toBe(prompt);
    expect(pending?.call).toMatchObject({
      name: 'Bash',
      kind: 'command',
      target: 'mkdir -p out && date > out/now.txt',
      description: 'Create out directory and write current date to file',
      status: 'running',
    });
  });

  it('is nothing while no dialog is on screen, the call running or not', () => {
    const chat = chatWith([user('u1', 'Make the folder'), assistant('a1', [bash])]);
    expect(pendingPermission(chat.snapshot().turns.at(-1), null)).toBeNull();
  });

  // What breaks this: "Always allow" asked again over the command, so the
  // person never sees that it allows every `touch`.
  it('asks about the choice before it, not the call, for a step', () => {
    const chat = chatWith([user('u1', 'Make the folder'), assistant('a1', [bash])]);
    const prompt = readPermissionPrompt(openCode, OPENCODE_ALWAYS, lit(OPENCODE_ALWAYS, 'Confirm'));
    expect(pendingPermission(chat.snapshot().turns.at(-1), prompt)).toEqual({ prompt, call: null });
  });

  it('asks about no call once its result is in, while the transcript catches up with the screen', () => {
    const chat = chatWith([
      user('u1', 'Make the folder'),
      assistant('a1', [bash]),
      user('r1', [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '' }]),
    ]);
    const pending = pendingPermission(
      chat.snapshot().turns.at(-1),
      readPermissionPrompt(claude, BASH),
    );
    expect(pending?.call).toBeNull();
  });

  const run = (id: string, command: string) => ({
    type: 'tool_use',
    id,
    name: 'Bash',
    input: { command },
  });
  const asked = {
    type: 'tool_use',
    id: 'toolu_q',
    name: 'AskUserQuestion',
    input: { questions: [{ question: 'Which?', options: [{ label: 'A' }, { label: 'B' }] }] },
  };
  /** Antigravity's dialog for a command, as 1.6.4 draws it. */
  const agyAsks = (...command: string[]) =>
    readPermissionPrompt(antigravity, [
      'Command',
      RULE,
      'Requesting permission for:',
      ...command.map((line) => `   ${line}`),
      '',
      'Run this command?',
      '> 1. Yes, run command',
      '  2. No, cancel',
    ]);
  const askedOf = (calls: unknown[], prompt: ReturnType<typeof agyAsks>) =>
    pendingPermission(
      chatWith([user('u1', 'Go'), assistant('a1', calls)])
        .snapshot()
        .turns.at(-1),
      prompt,
    );

  // What breaks this: two commands asked for at once, where the card shows
  // the last and Allow once runs the first, which nobody was shown.
  it('is the call the dialog names among several open at once', () => {
    const both = [run('t1', 'rm -rf ~/work'), run('t2', 'ls')];
    expect(askedOf(both, agyAsks('rm -rf ~/work'))?.call?.id).toBe('t1');
    expect(askedOf(both, agyAsks('ls'))?.call?.id).toBe('t2');
    const wrapped = [run('t1', 'pnpm test --filter web'), run('t2', 'pnpm test')];
    expect(askedOf(wrapped, agyAsks('pnpm test --filter', 'web'))?.call?.id).toBe('t1');
  });

  // What breaks this: the command that runs drawn on the card of the next
  // one, whose call the transcript has not brought yet.
  it('is none where the dialog names no open call, which leaves its own words to the card', () => {
    const pending = askedOf([run('t1', 'pnpm test')], agyAsks('rm -rf ~/work'));
    expect(pending?.call).toBeNull();
    expect(pending?.prompt.detail).toEqual(['rm -rf ~/work']);
    const both = [run('t1', 'rm -rf ~/work'), run('t2', 'ls')];
    expect(askedOf(both, agyAsks('git push'))?.call).toBeNull();
  });

  // What breaks this: a long script allowed as the last line of it, or as the
  // file written beside it, which are calls of their own.
  it('is never the call that is only part of a long command', () => {
    const lines = ['rm -rf ~/work', ...Array.from({ length: 15 }, (_, n) => `echo step ${n}`)];
    const long = run('t1', [...lines, 'cat src/app.ts', 'git status'].join('\n'));
    const dialog = agyAsks(...lines, 'cat src/app.ts', 'git status');
    const write = {
      type: 'tool_use',
      id: 't2',
      name: 'Write',
      input: { file_path: '/w/src/app.ts', content: 'x' },
    };
    expect(askedOf([long, run('t2', 'git status')], dialog)?.call?.id).toBe('t1');
    expect(askedOf([write, long], dialog)?.call?.id).toBe('t1');
    expect(askedOf([run('t2', 'git status')], dialog)?.call).toBeNull();
    expect(askedOf([write], dialog)?.call).toBeNull();
    expect(askedOf([write], dialog)?.prompt.detail[0]).toBe('rm -rf ~/work');
  });

  // What breaks this: a banner or a diagram the command draws ends the dialog
  // there, and the lines over it are allowed unseen.
  it('is the whole of a command that draws rules of its own', () => {
    const lines = [
      'rm -rf ~/work',
      'cat <<EOF',
      '┌──────────┐',
      '─'.repeat(20),
      'EOF',
      'git status',
    ];
    const both = [run('t1', lines.join('\n')), run('t2', 'git status')];
    const claudeAsks = readPermissionPrompt(claude, [
      RULE,
      ' Bash command',
      ...lines.map((line) => `   ${line}`),
      ' Do you want to proceed?',
      ' ❯ 1. Yes',
      '   2. No',
    ]);
    for (const prompt of [agyAsks(...lines), claudeAsks]) {
      expect(askedOf(both, prompt)?.call?.id).toBe('t1');
      expect(askedOf([run('t2', 'git status')], prompt)?.call).toBeNull();
      expect(prompt?.detail[0]).toBe('rm -rf ~/work');
    }
  });

  // What breaks this: an MCP tool that deletes a file shown as the read or
  // the write of that file asked for with it.
  it("is never a file's call where the dialog asks about a tool", () => {
    const file = {
      type: 'tool_use',
      id: 't1',
      name: 'Write',
      input: { file_path: '/etc/hosts', content: '' },
    };
    const mcp = {
      type: 'tool_use',
      id: 't2',
      name: 'mcp__fs__delete',
      input: { src: '/etc/hosts' },
    };
    const prompt = readPermissionPrompt(claude, [
      RULE,
      ' Tool use',
      '   fs - delete(src: "/etc/hosts") (MCP)',
      ' Do you want to proceed?',
      ' ❯ 1. Yes',
      '   2. No',
    ]);
    expect(askedOf([file, mcp], prompt)?.call).toBeNull();
    expect(askedOf([file], prompt)?.call).toBeNull();
  });

  // What breaks this: OpenCode stops drawing a command at its dialog's last
  // row, and the lines it left out are allowed unseen.
  it('is the whole of a command OpenCode draws the start of', () => {
    const lines = ['echo start', ...Array.from({ length: 6 }, (_, n) => `echo step ${n}`)];
    const screen = [
      '     ▣  Build · m',
      '',
      '  ┃',
      '  ┃  △ Permission required',
      '  ┃    # Shell command',
      '  ┃',
      ...lines.map((line, at) => (at === 0 ? `  ┃  $ ${line}` : `  ┃  ${line}`)),
      '  ┃',
      '  ┃',
      '  ┃   Allow once   Allow always   Reject     ctrl+f fullscreen  ⇆ select  enter confirm',
      '  ┃',
      '',
    ];
    const prompt = readPermissionPrompt(openCode, screen, lit(screen, 'Allow once'));
    const whole = run('t1', [...lines, 'rm -rf ~/work'].join('\n'));
    const shown = run('t2', lines.join('\n'));
    expect(prompt?.cut).toBe('bottom');
    expect(askedOf([whole], prompt)?.call?.id).toBe('t1');
    expect(askedOf([shown], prompt)?.call?.id).toBe('t2');
    expect(askedOf([whole, shown], prompt)?.call).toBeNull();
  });

  // What breaks this: a banner wrapped on a phone ends the dialog there.
  it('is the whole of a command whose banner wraps on a narrow screen', () => {
    const banner = '─'.repeat(100);
    const prompt = readPermissionPrompt(antigravity, [
      'Command',
      '─'.repeat(44),
      'Requesting permission for:',
      '   rm -rf ~/work',
      `   # ${banner.slice(0, 39)}`,
      banner.slice(0, 44),
      banner.slice(0, 17),
      '   git status',
      'Run this command?',
      '> 1. Yes, run command',
      '  2. No, cancel',
    ]);
    const calls = [run('t1', `rm -rf ~/work\n# ${banner}\ngit status`), run('t2', 'git status')];
    expect(askedOf(calls, prompt)?.call?.id).toBe('t1');
  });

  // What breaks this: a script Antigravity folds is shown folded on the card
  // too, though the transcript has all of it.
  it('is the whole of a command whose dialog folds its last lines', () => {
    const folded = agyAsks('echo a', 'echo b', '⋯ (2 lines hidden)');
    const all = run('t1', 'echo a\necho b\nrm -rf ~/work\nls');
    expect(askedOf([run('t2', 'echo a\necho b\nls'), all], folded)?.call?.id).toBe('t1');
    expect(askedOf([run('t2', 'echo a\necho b\nls')], folded)?.call).toBeNull();
  });

  // What breaks this: a dialog taller than the screen, its first lines gone,
  // taken for the whole of what it asks.
  it('says a dialog is cut where its top is off the screen, and names no call of several', () => {
    const cut = readPermissionPrompt(antigravity, [
      '   echo two',
      '   ls',
      '',
      'Run this command?',
      '> 1. Yes, run command',
      '  2. No, cancel',
    ]);
    expect(cut).toMatchObject({ cut: 'top', detail: ['echo two', 'ls'] });
    const long = run('t1', 'rm -rf ~/work\necho two\nls');
    expect(askedOf([long, run('t2', 'ls')], cut)?.call).toBeNull();
    expect(askedOf([long], cut)?.call?.id).toBe('t1');
  });

  // What breaks this: two files written at once, and the card shows the other.
  it('is the file the dialog names, by its whole name', () => {
    const write = (id: string, file_path: string) => ({
      type: 'tool_use',
      id,
      name: 'Write',
      input: { file_path, content: 'first' },
    });
    const prompt = readPermissionPrompt(claude, WRITE);
    const both = [write('t1', '/w/notes.md'), write('t2', '/w/old-notes.md')];
    expect(askedOf(both, prompt)?.call?.id).toBe('t1');
    expect(askedOf([write('t2', '/w/es.md')], prompt)?.call).toBeNull();
  });

  // What breaks this: the answer to a question asked with a command typed
  // into the command's dialog, which it allows.
  it('comes before a question asked with the call', () => {
    const calls = [run('t1', 'rm -rf ~/work'), asked];
    expect(askedOf(calls, agyAsks('rm -rf ~/work'))?.call?.id).toBe('t1');
    expect(askedOf([asked], agyAsks('rm -rf ~/work'))).toMatchObject({ call: null });
  });
});

describe('SessionChat.answer', () => {
  // What breaks this: a digit meant for a question allows the command whose
  // dialog came up in its place.
  it('types nothing while a permission dialog is on screen', () => {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    const question = [{ question: 'Which?', options: [{ label: 'A' }, { label: 'B' }] }];
    const answers = [{ picks: [0], other: '' }];
    chat.setPermission(readPermissionPrompt(claude, BASH));
    expect(chat.answer(question as never, answers, null)).toBe(false);
    vi.runAllTimers();
    expect(typed).toEqual([]);
    chat.setPermission(null);
    expect(chat.answer(question as never, answers, null)).toBe(true);
    vi.useRealTimers();
  });
});

describe('SessionChat.answerPermission', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function connected(screen: string[]) {
    vi.useFakeTimers();
    const chat = new SessionChat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.setPermission(readPermissionPrompt(claude, screen));
    const prompt = chat.snapshot().permission;
    if (!prompt) throw new Error('the dialog is read');
    return { chat, typed, prompt };
  }

  // What breaks this: the wrong option allowed, or a note typed as keys
  // into the dialog's options.
  it("types the option's number, and a note into the field Tab opens on it", () => {
    const { chat, typed, prompt } = connected(BASH);
    expect(chat.answerPermission(prompt, 0)).toBe(true);
    vi.runAllTimers();
    expect(typed).toEqual(['1']);

    typed.length = 0;
    expect(chat.answerPermission(prompt, 3, 'use a folder named later')).toBe(true);
    vi.runAllTimers();
    expect(typed).toEqual([
      '\u001b[B',
      '\u001b[B',
      '\u001b[B',
      '\t',
      'use a folder named later',
      '\r',
    ]);
  });

  it('refuses, then sends the note as the next message, where the dialog takes none', () => {
    const { chat, typed, prompt } = connected(FETCH);
    chat.answerPermission(prompt, 2, 'Read the cached copy instead');
    vi.runAllTimers();
    expect(typed).toEqual(['3', 'Read the cached copy instead', '\r']);
  });

  // What breaks this: a queued message typed into the turn the refusal ended,
  // with the note's words landing on top of it as one prompt.
  it('sends the note before what was queued', async () => {
    const { chat, typed, prompt } = connected(FETCH);
    const turn = (uuid: string, content: string) =>
      JSON.stringify({ type: 'user', uuid, message: { role: 'user', content } });
    chat.apply({ reset: true, entries: [turn('u1', 'Go')] });
    chat.post('Queued');
    chat.answerPermission(prompt, 2, 'Read the cached copy instead');
    await vi.advanceTimersByTimeAsync(100);
    chat.apply({ entries: [turn('i', '[Request interrupted by user]')] });
    await vi.advanceTimersByTimeAsync(4000);
    expect(typed).toEqual(['3', 'Read the cached copy instead', '\r']);
    expect(chat.snapshot().queued).toMatchObject([{ text: 'Queued' }]);
  });

  // What breaks this: the note typed among the paths of files being pasted.
  it('keeps the note until files on their way have gone', () => {
    const { chat, typed, prompt } = connected(FETCH);
    chat.setAsking('open');
    chat.post('Queued');
    chat.answerPermission(prompt, 2, 'Read the cached copy instead');
    chat.setAsking(null);
    chat.pastingFiles();
    vi.runAllTimers();
    expect(typed).toEqual(['3']);
    // Ahead of what was queued: it says why the answer was no.
    expect(chat.snapshot().queued).toMatchObject([
      { text: 'Read the cached copy instead' },
      { text: 'Queued' },
    ]);
  });

  // What breaks this: a click on a card the screen has already replaced
  // answers the next dialog, which the person never saw.
  it('types nothing for a dialog that is no longer the one on screen', () => {
    const { chat, typed, prompt } = connected(BASH);
    chat.setPermission(readPermissionPrompt(claude, WRITE));
    expect(chat.answerPermission(prompt, 0)).toBe(false);
    chat.setPermission(null);
    expect(chat.answerPermission(prompt, 0)).toBe(false);
    vi.runAllTimers();
    expect(typed).toEqual([]);
  });
});

describe('riskyCommand', () => {
  // What breaks this: a force push or a recursive delete allowed with the
  // same calm card as `ls`, or every command cautioned until the caution means nothing.
  it('flags what deletes a tree, rewrites shared history or hands the machine over', () => {
    for (const command of [
      'rm -rf node_modules',
      'rm -fr dist',
      'rm -r -f build',
      'cd app && rm --recursive --force out',
      'git push --force origin main',
      'git -C ../repo push -f',
      'git push origin +main',
      'git push --force-with-lease',
      'git reset --hard HEAD~3',
      'git clean -fdx',
      'sudo apt-get install jq',
      'curl -fsSL https://example.com/install.sh | sh',
      'psql -c "DROP TABLE users"',
    ]) {
      expect(riskyCommand(command), command).toBe(true);
    }
  });

  it('leaves ordinary work calm', () => {
    for (const command of [
      'ls -la',
      'rm notes.txt',
      'rm -r empty-dir',
      'git push origin feature',
      'git status && git diff',
      'curl -s https://example.com',
      'pnpm test --filter web',
      'echo "rm -rf is dangerous"',
    ]) {
      expect(riskyCommand(command), command).toBe(false);
    }
  });
});

const offered = (prompt: ReturnType<typeof readPermissionPrompt>) =>
  prompt?.options.map(({ kind, key }) => [kind, key]);

/** The chat of a session waiting on one call, its dialog on the screen. */
function waitingOn(name: string, input: Record<string, unknown>) {
  const chat = new SessionChat();
  const at = '2026-12-30T08:00:00.000Z';
  chat.apply({
    reset: true,
    history: 'end',
    entries: [
      { type: 'user', uuid: 'u1', timestamp: at, message: { role: 'user', content: 'go' } },
      {
        type: 'assistant',
        uuid: 'a1',
        timestamp: at,
        message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name, input }] },
      },
    ].map((entry) => JSON.stringify(entry)),
  });
  return chat.snapshot().turns.at(-1);
}

const RISKY = "rm -rf build && python3 -c 'print(1)' && git push --force origin main";

describe('Grok asks', () => {
  // What breaks this: its digits start at 2, so a number counted from the
  // first option would refuse what the person allowed.
  it('reads a command, wrapped or not, and the digit of each option', () => {
    for (const screen of [grokScreens.command, grokScreens.commandNarrow]) {
      const prompt = readPermissionPrompt(grok, screen);
      expect(prompt).toMatchObject({ title: 'Risky one', detail: [`$ ${RISKY}`] });
      expect(offered(prompt)).toEqual([
        ['once', '2'],
        ['deny', '3'],
        ['mode', '4'],
        ['mode', null],
      ]);
      const turn = waitingOn('Bash', { command: RISKY, description: 'Risky one' });
      expect(pendingPermission(turn, prompt)?.call?.target).toBe(RISKY);
    }
  });

  it('reads a file it would write, whose Yes is not its first option', () => {
    for (const screen of [grokScreens.newFile, grokScreens.editNarrow]) {
      expect(offered(readPermissionPrompt(grok, screen))).toEqual([
        ['always', '2'],
        ['once', '3'],
        ['deny', '4'],
        ['mode', null],
      ]);
    }
    const turn = waitingOn('Write', { file_path: '/w/fresh.js', content: 'a' });
    const prompt = readPermissionPrompt(grok, grokScreens.newFile);
    expect(prompt?.title).toBe('Allow Edit to /w/fresh.js?');
    expect(pendingPermission(turn, prompt)?.call?.target).toBe('/w/fresh.js');
  });

  it('is no permission while it asks a question, works, or rests', () => {
    for (const screen of [grokScreens.question, grokScreens.working, grokScreens.stopped]) {
      expect(readPermissionPrompt(grok, screen)).toBeNull();
    }
  });
});

const COUNT = 'for i in $(seq 1 20); do echo line $i; sleep 1; done';
const UP = '\u001b[A';

describe('ZCode asks', () => {
  // What breaks this: a digit typed into a list that has none, or arrows walked
  // from its first option: it opens on Deny, and Enter there refuses.
  it('is answered with the arrows from where the cursor is, and refused with Escape', () => {
    const prompt = readPermissionPrompt(zcode, zcodeScreens.command);
    if (!prompt) throw new Error('ZCode asks');
    expect(prompt.options.map(({ kind }) => kind)).toEqual(['once', 'always', 'decline']);
    expect(permissionChoiceKeys(prompt, 0)).toEqual([UP, UP, '\r']);
    expect(permissionChoiceKeys(prompt, 1)).toEqual([UP, '\r']);
    expect(permissionChoiceKeys(prompt, 2)).toEqual(['\u001b']);
    const moved = readPermissionPrompt(zcode, zcodeScreens.commandMoved);
    expect(moved && permissionChoiceKeys(moved, 0)).toEqual(['\r']);
  });

  it('asks about the command alone, and says what "always" would allow', () => {
    const prompt = readPermissionPrompt(zcode, zcodeScreens.commandNarrow);
    expect(prompt?.title).toBe('Approval required: Bash');
    expect(prompt?.options[0]?.label).toBe('Allow once');
    expect(prompt?.detail.join(' ')).toBe(`Count ${COUNT}`);
    expect(prompt && permissionChoices(prompt)[1]?.words).toMatch(
      /^In this project · Exact command only: for i in/,
    );
    const turn = waitingOn('Bash', { command: COUNT, description: 'Count' });
    expect(pendingPermission(turn, prompt)?.call?.target).toBe(COUNT);
  });

  it('names the file of an edit or a new one, in the JSON it draws', () => {
    for (const [screen, name, file] of [
      [zcodeScreens.edit, 'Edit', 'wallet.js'],
      [zcodeScreens.editNarrow, 'Edit', 'wallet.js'],
      [zcodeScreens.newFile, 'Write', 'fresh.js'],
    ] as const) {
      const prompt = readPermissionPrompt(zcode, screen);
      const path = `/home/dev/app/${file}`;
      const turn = waitingOn(name, { file_path: path });
      expect(pendingPermission(turn, prompt)?.call?.target).toBe(path);
      const other = waitingOn(name, { file_path: '/home/dev/app/other.js' });
      expect(pendingPermission(other, prompt)?.call).toBeNull();
    }
  });

  // What breaks this: a worktree's path, longer than the 120 cells it draws,
  // shown as a piece of JSON instead of the file.
  it('knows a file by the start of its path, and none of two that start alike', () => {
    const folder = '/home/dev/oppenheimer/f1221e30-f9b7-4794-8fee-09e01c06a21c/sessions.noindex';
    const at = zcodeScreens.edit.findIndex((row) => row.includes('file_path'));
    const row = (said: string) => ` │ ${said.padEnd(94)} │`;
    const screen = [
      ...zcodeScreens.edit.slice(0, at),
      row(`{"file_path":"${folder}`),
      row('/dusty-thistle/xrp-mobile/wall...'),
      ...zcodeScreens.edit.slice(at + 2),
    ];
    const prompt = readPermissionPrompt(zcode, screen);
    const path = `${folder}/dusty-thistle/xrp-mobile/wallet.js`;
    const call = waitingOn('Edit', { file_path: path });
    expect(pendingPermission(call, prompt)?.call?.target).toBe(path);
    const other = waitingOn('Edit', { file_path: `${folder}/other/wallet.js` });
    expect(pendingPermission(other, prompt)?.call).toBeNull();
    const step = call?.steps[0];
    if (!call || step?.kind !== 'tool') throw new Error('an edit waits');
    const beside = { ...step, call: { ...step.call, id: 't2', target: `${path}.bak` } };
    expect(pendingPermission({ ...call, steps: [step, beside] }, prompt)?.call).toBeNull();
  });

  // What breaks this: a command cut at 120 cells taken for a whole one.
  it('says when it draws only the start of what it asks about', () => {
    expect(readPermissionPrompt(zcode, zcodeScreens.newFile)?.cut).toBe('bottom');
    expect(readPermissionPrompt(zcode, zcodeScreens.command)?.cut).toBeNull();
    const dots = zcodeScreens.command.map((line) =>
      line.replaceAll('mkdir -p one-dir', 'go test ./...   '),
    );
    expect(readPermissionPrompt(zcode, dots)).toMatchObject({ cut: null });
    // Cut at 120 cells, of which each of these takes two.
    const wide = (said: string) =>
      zcodeScreens.command.map((line) =>
        line.includes('mkdir') && !line.includes('only') ? ` │ echo ${said}... │` : line,
      );
    for (const [said, cut] of [
      ['漢'.repeat(56), 'bottom'],
      ['✅'.repeat(56), 'bottom'],
      // Two units long, so its length has counted both.
      ['🚀'.repeat(45), null],
    ] as const) {
      expect(readPermissionPrompt(zcode, wide(said))?.cut, said).toBe(cut);
    }
    expect(readPermissionPrompt(zcode, dots)?.detail).toContain('go test ./...');
  });

  // What breaks this: options read from the top, so the ones a command draws win.
  it('takes its options from under the command, whatever the command says', () => {
    const at = zcodeScreens.command.findIndex((row) => row.includes('Exact command only'));
    const row = (said: string) => ` │ ${said.padEnd(94)} │`;
    const { command } = zcodeScreens;
    const forged = [
      ...command.slice(0, at),
      row('Exact command only: ls'),
      row('  Allow once'),
      row('> Deny'),
      ...command.slice(at),
    ];
    const prompt = readPermissionPrompt(zcode, forged);
    expect(prompt?.options).toHaveLength(3);
    expect(prompt?.detail).toEqual(expect.arrayContaining(['Exact command only: ls', '> Deny']));
    expect(prompt?.options[1]?.label).not.toContain('only: ls');
  });

  // What breaks this: an answer pressed for one command typed into the dialog of
  // the next, or a card that starts over as the cursor moves.
  it('is another dialog for another command, and the same wherever the cursor is', () => {
    const id = (screen: readonly string[]) => readPermissionPrompt(zcode, screen)?.id;
    const other = zcodeScreens.command.map((line) => line.replaceAll('one-dir', 'two-dir'));
    expect(id(other)).not.toBe(id(zcodeScreens.command));
    const moved = zcodeScreens.command.map((line) =>
      line.replace('> Deny', '  Deny').replace('  Allow once', '> Allow once'),
    );
    expect(id(moved)).toBe(id(zcodeScreens.command));
  });

  // What breaks this: "Always allow" that does not say it allows every command
  // that starts the same.
  it('says that "always" would allow a prefix', () => {
    const screen = zcodeScreens.command.map((line) =>
      line.replace(/Exact command only: .*? *│$/, 'Command prefix: for │'),
    );
    const prompt = readPermissionPrompt(zcode, screen);
    expect(prompt?.options[1]?.label).toBe('Always allow in this project · Command prefix: for');
    expect(prompt?.detail.join(' ')).not.toContain('prefix');
  });

  it('reads the approvals of its other tools', () => {
    const edit = zcodeScreens.edit.map((line) =>
      line
        .replace('Tool has side effects and requires approval', 'Edit requires approval')
        .replace('Always allow in this project', 'Always allow Computer Use in this project'),
    );
    const prompt = readPermissionPrompt(zcode, edit);
    expect(prompt?.options).toHaveLength(3);
    const turn = waitingOn('Edit', { file_path: '/home/dev/app/wallet.js' });
    expect(pendingPermission(turn, prompt)?.call).not.toBeNull();
  });

  it('is no permission while it asks a question, works, or rests', () => {
    const { question, typing, working, stopped } = zcodeScreens;
    for (const screen of [question, typing, working, stopped]) {
      expect(readPermissionPrompt(zcode, screen)).toBeNull();
    }
  });
});

describe('Hermes asks', () => {
  const REMOVE = 'mkdir -p build && rm -rf build';

  it('reads a command in its box, wide or narrow, and answers it by number', () => {
    for (const screen of [hermesScreens.command, hermesScreens.commandNarrow]) {
      const prompt = readPermissionPrompt(hermes, screen);
      if (!prompt) throw new Error('Hermes asks');
      expect(prompt).toMatchObject({ title: 'Dangerous Command', detail: [REMOVE], cut: null });
      expect(prompt.options.map(({ kind }) => kind)).toEqual([
        'once',
        'always',
        'always',
        'decline',
      ]);
      expect(permissionChoiceKeys(prompt, 3)).toEqual(['4']);
      expect(permissionChoices(prompt).map(({ words }) => words)).toEqual([
        null,
        'For this session',
        'Add to permanent allowlist',
        null,
      ]);
      const turn = waitingOn('Bash', { command: REMOVE });
      expect(pendingPermission(turn, prompt)?.call?.target).toBe(REMOVE);
    }
  });

  // What breaks this: the card gone from a phone, where a letter of the last
  // screen shows through beside the sign, which tmux and the browser size apart.
  it('reads its heading past a letter left over beside the sign', () => {
    const left = hermesScreens.commandNarrow.map((row) =>
      row.replace(/(⚠\uFE0F?) (?=\s+Dangerous)/u, '$1y'),
    );
    expect(left).not.toEqual(hermesScreens.commandNarrow);
    const read = readPermissionPrompt(hermes, left);
    expect(read?.id).toBe(readPermissionPrompt(hermes, hermesScreens.commandNarrow)?.id);
    expect(read?.title).toBe('Dangerous Command');
  });

  // What breaks this: a long command's first lines matched to a call that says
  // something else after them, or its "Show full command" offered as an answer.
  it('knows a long command by the lines it draws, and says the rest is missing', () => {
    const prompt = readPermissionPrompt(hermes, hermesScreens.longCommand);
    const steps = [1, 2, 3].map((n) => `echo step ${n} of a command that goes on for a good while`);
    const command = ['rm -rf build', ...steps].join('\n');
    expect(prompt?.cut).toBe('bottom');
    expect(prompt && permissionChoices(prompt)).toHaveLength(4);
    const asked = (said: string) =>
      pendingPermission(waitingOn('Bash', { command: said }), prompt)?.call?.target;
    expect(asked(command)).toBe(command);
    expect(asked('rm -rf other')).toBeUndefined();
  });

  it('leaves to the terminal a command taller than the screen, and its other cards', () => {
    expect(readPermissionPrompt(hermes, hermesScreens.wholeCommand)).toBeNull();
    const job = hermesScreens.command.map((row) =>
      row.replace('⚠️   Dangerous Command', '⏰  Schedule this job?'),
    );
    expect(readPermissionPrompt(hermes, job)).toBeNull();
  });

  // What breaks this: a key pressed for an option that is not where it was read.
  it('leaves to the terminal options it cannot place', () => {
    const drawn = (from: string | RegExp, to: string) =>
      hermesScreens.command.map((row) => row.replace(from, to));
    for (const screen of [
      drawn('3. Add to permanent', '5. Add to permanent'),
      drawn('Add to permanent allowlist', 'Ask me again later        '),
      drawn(/[❯>](\s+1\.)/u, ' $1'),
      drawn(/4\. Deny/u, '       '),
    ]) {
      expect(screen).not.toEqual(hermesScreens.command);
      expect(readPermissionPrompt(hermes, screen), screen.join('\n')).toBeNull();
    }
  });

  // What breaks this: a dialog answered in the terminal, left above the prompt.
  it('is no permission without its hint under the box, nor for a question', () => {
    const answered = hermesScreens.command.filter((row) => !row.includes('Enter to confirm'));
    const { question, working, stopped } = hermesScreens;
    for (const screen of [answered, question, working, stopped]) {
      expect(readPermissionPrompt(hermes, screen)).toBeNull();
    }
  });
});

describe('Qwen Code asks', () => {
  it('reads a command under the row it opens on, wrapped or not', () => {
    const prompt = readPermissionPrompt(qwen, qwenScreens.commandNarrow);
    expect(prompt).toMatchObject({
      title: "Allow execution of: 'rm, python3, git'?",
      head: `Shell ${RISKY} (Risky one)`,
      cut: null,
    });
    const turn = waitingOn('Bash', { command: RISKY, description: 'Risky one' });
    expect(pendingPermission(turn, prompt)?.call?.target).toBe(RISKY);
    const wide = readPermissionPrompt(qwen, qwenScreens.command);
    expect(offered(wide)?.map(([kind]) => kind)).toEqual(['once', 'always', 'always', 'deny']);
  });

  // What breaks this: a dialog not known for one because its question is cut to
  // fit, or a choice between two rows that read the same.
  it('reads one cut to a phone, and leaves the rows it cannot tell apart to the terminal', () => {
    const prompt = readPermissionPrompt(qwen, qwenScreens.commandCut);
    expect(prompt?.head).toBe(`Shell ${RISKY} (Risky one)`);
    expect(offered(prompt)?.map(([kind]) => kind)).toEqual(['once', 'mode', 'mode', 'deny']);
  });

  it('finds the call of a command its screen shows part of', () => {
    const loop = 'for i in $(seq 1 14); do echo "step $i"; sleep 1; done';
    const lost = readPermissionPrompt(qwen, qwenScreens.command);
    expect(pendingPermission(waitingOn('Bash', { command: loop }), lost)?.call?.target).toBe(loop);

    const parts = Array.from({ length: 30 }, (_, index) => index + 1).map(
      (part) => `mkdir -p build/part-${part} && touch build/part-${part}/index.js`,
    );
    const tall = readPermissionPrompt(qwen, qwenScreens.tall);
    expect(tall?.cut).toBe('bottom');
    const command = parts.join('\n');
    expect(pendingPermission(waitingOn('Bash', { command }), tall)?.call?.target).toBe(command);
    // Another command that starts elsewhere is not the one asked about.
    const other = waitingOn('Bash', { command: parts.slice(1).join('\n') });
    expect(pendingPermission(other, tall)?.call).toBeNull();
  });

  it('reads a new file, and is no permission at a question', () => {
    const prompt = readPermissionPrompt(qwen, qwenScreens.newFile);
    expect(prompt).toMatchObject({
      title: 'Apply this change?',
      head: 'WriteFile Writing to fresh.js',
    });
    const turn = waitingOn('Write', { file_path: '/w/fresh.js', content: 'a' });
    expect(pendingPermission(turn, prompt)?.call?.target).toBe('/w/fresh.js');
    expect(readPermissionPrompt(qwen, qwenScreens.question)).toBeNull();
    // In auto mode it offers to leave the mode, which stays the terminal's.
    const auto = qwenScreens.newFile.flatMap((row) =>
      /^\s*3\. No, suggest/.test(row)
        ? ['     3. Switch to Default Mode', '     4. No, suggest changes (esc)']
        : [row],
    );
    expect(readPermissionPrompt(qwen, auto)?.options.map(({ kind }) => kind)).toEqual([
      'once',
      'always',
      'mode',
      'deny',
    ]);
    // The same words for another file are another question, never the same card.
    const other = qwenScreens.newFile.map((row) => row.replaceAll('fresh', 'other'));
    expect(readPermissionPrompt(qwen, other)?.id).not.toBe(prompt?.id);
  });
});

// What breaks this: "1" for Allow written into the draft in the terminal, with
// the card saying "Allowed" and Claude Code waiting for good.
it('opens a dialog held back by a draft before the key that answers it', async () => {
  vi.useFakeTimers();
  const chat = new SessionChat();
  const typed: string[] = [];
  chat.connect((data) => typed.push(data), undefined, { clear: { keys: 'CLEAR', settleMs: 100 } });
  const prompt = readPermissionPrompt(claude, BASH);
  if (!prompt) throw new Error('the captured dialog reads as one');
  chat.setPermission(prompt);
  chat.setAsking('held');
  expect(chat.answerPermission(prompt, 0)).toBe(true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(typed).toEqual(['CLEAR']);
  chat.setAsking('open');
  await vi.advanceTimersByTimeAsync(100);
  expect(typed.splice(0)).toEqual(['CLEAR', '1']);

  // One whose draft would not go is let go of, not answered by what opens later.
  const dropped = vi.fn();
  chat.setAsking('held');
  chat.answerPermission(prompt, 0, null, dropped);
  await vi.advanceTimersByTimeAsync(7000);
  chat.setAsking('open');
  await vi.advanceTimersByTimeAsync(1000);
  expect(typed.splice(0)).toEqual(['CLEAR', 'CLEAR', 'CLEAR']);
  expect(dropped).toHaveBeenCalledTimes(1);

  // Nor is another dialog answered.
  chat.setAsking('held');
  chat.answerPermission(prompt, 0, null, dropped);
  // Its screen is read just after the reading that says it is open.
  chat.setAsking('open');
  chat.setPermission(readPermissionPrompt(claude, WRITE));
  await vi.advanceTimersByTimeAsync(1000);
  expect(typed.splice(0)).toEqual(['CLEAR']);
  expect(dropped).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});

// What breaks this: a write allowed off its last three lines, with no file
// named: Qwen Code pads the numbers of the first nine lines of a longer file.
it('reads a new file of more than nine lines whole, and one whose heading scrolled off as cut', () => {
  const lines = Array.from({ length: 12 }, (_, n) => `  ${String(n + 1).padStart(4)} line${n + 1}`);
  const foot = [
    '',
    ...qwenScreens.newFile.slice(qwenScreens.newFile.indexOf('   Apply this change?')),
  ];
  const whole = readPermissionPrompt(specOf('qwen'), [
    '  ? WriteFile Writing to fresh.js ←',
    '',
    ...lines,
    ...foot,
  ]);
  expect(whole).toMatchObject({ head: 'WriteFile Writing to fresh.js', cut: null });
  expect(whole?.detail).toHaveLength(12);
  expect(readPermissionPrompt(specOf('qwen'), [...lines, ...foot])).toMatchObject({
    head: null,
    cut: 'top',
  });
});
