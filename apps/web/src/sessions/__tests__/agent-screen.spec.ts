import { SessionChat } from '@oppenheimer/frontend-consumer';
import { stopOf, stopQuitsMsOf } from '@oppenheimer/shared/agents';
import { permissionPromptOf } from '@oppenheimer/shared/sessions';
import { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bindAgentActivity } from '../session-terminal/lib/agent-activity';
import { bindFeedbackDraft } from '../session-terminal/lib/feedback-draft';
import { bindPermissionPrompt } from '../session-terminal/lib/permission-prompt';
import { chatWatchers, connectChat } from '../session-terminal/lib/terminal-chat';

/**
 * What the chat learns off the agent's screen, through a real xterm: how an
 * open turn ended, and that the next key would answer a question. The
 * regressions: a turn at work for good because the reading never reached the
 * chat, or a message typed into a permission. The screens are Qwen Code
 * 0.35.0's, whose transcript never says that a turn failed.
 */

const RULE = `  ${'─'.repeat(30)}`;
const FAILED = [
  '  > draw it',
  '  ✕ [API Error: 400 This model does not take images.]',
  RULE,
  '  >   Type your message',
  RULE,
];
const ASKING = [
  '  > run it',
  "   Allow execution of: 'rm'?",
  '   › 1. Yes, allow once',
  '  ⠏ Waiting for user confirmation...',
];

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function watched() {
  const chat = new SessionChat();
  const typed: string[] = [];
  chat.connect((data) => typed.push(data));
  // Narrower than the reason, which xterm wraps onto a second row.
  const term = new Terminal({ cols: 40, rows: 9, allowProposedApi: true });
  const { activity } = chatWatchers({ chat, agent: 'qwen' });
  if (!activity) throw new Error('a chat over a terminal reads its agent');
  const unbind = bindAgentActivity(term, activity);
  const draw = async (rows: readonly string[]) => {
    term.write(`\u001b[2J\u001b[H${rows.join('\r\n')}`);
    await vi.advanceTimersByTimeAsync(300);
  };
  return { chat, typed, draw, unbind };
}

const prompt = JSON.stringify({
  type: 'user',
  uuid: 'u1',
  message: { role: 'user', content: 'draw it' },
});

it('ends a turn with why it failed, whole where the screen wrapped it', async () => {
  const { chat, draw, unbind } = watched();
  chat.apply({ reset: true, entries: [prompt] });
  await draw(FAILED);
  await vi.advanceTimersByTimeAsync(3000);
  expect(chat.snapshot().turns.at(-1)).toMatchObject({
    working: false,
    steps: [{ kind: 'reply', text: '**Error**: 400 This model does not take images.' }],
  });
  unbind();
});

it('holds a message while the agent asks, and lets it go with the question or the terminal', async () => {
  const { chat, typed, draw, unbind } = watched();
  await draw(ASKING);
  chat.post('slow down');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(typed).toEqual([]);
  await draw([RULE, '  >   Type your message', RULE]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(typed).toEqual(['slow down', '\r']);

  await draw(ASKING);
  expect(chat.snapshot().asking).toBe('open');
  unbind();
  expect(chat.snapshot().asking).toBeNull();
});

// What breaks this: Stop on a Grok session pressing Escape, which Grok ignores.
it('stops an agent with its own key, over the stream the terminal types on', () => {
  const chat = new SessionChat();
  const sent: string[] = [];
  const release = connectChat(
    { chat, stop: stopOf('grok') },
    { send: (data) => void sent.push(data) },
  );
  chat.apply({ reset: true, entries: [prompt] });
  chat.interrupt();
  expect(sent).toEqual(['\u0003']);
  release();
});

// What breaks this: Hermes' second Ctrl+C typed at once, which quits it, since
// the chat was never told to hold it back.
it('holds back a second Stop that would quit the agent', () => {
  const chat = new SessionChat();
  const send = vi.fn();
  connectChat({ chat, stop: stopOf('hermes'), stopQuitsMs: stopQuitsMsOf('hermes') }, { send });
  chat.apply({ reset: true, entries: [prompt] });
  chat.setActivity({ verb: null, detail: null });
  chat.interrupt();
  chat.interrupt();
  expect(send).toHaveBeenCalledTimes(1);
});

// What breaks this: a title that filled the row to its last cell read with its
// words run together, or the card not read at all.
it('reads the feedback Claude Code drafted, whole where the screen wrapped it', async () => {
  const term = new Terminal({ cols: 41, rows: 10, allowProposedApi: true });
  let title: string | null | undefined;
  const unbind = bindFeedbackDraft(term, (feedback) => {
    title = feedback?.title;
  });
  // Forty-one cells, the last of them the space between two words.
  const first = '✻ Bug report drafted: Took write actions ';
  term.write(
    [
      `${first}again`,
      '1 to review · 2 to send · 0 to dismiss',
      '─'.repeat(40),
      '❯ ',
      '─'.repeat(40),
    ].join('\r\n'),
  );
  await vi.advanceTimersByTimeAsync(300);
  expect(title).toBe('Took write actions again');
  unbind();
});

/** ZCode's permission, as wide as the screen. */
const cols = 60;
const permissionRows = [
  // Text to its last cell, with the box right under it.
  `   Tool Bash ${'.'.repeat(cols - 13)}`,
  ` ┌─Approval required: Bash${'─'.repeat(33)}┐`,
  ...[
    ' mkdir -p one-dir',
    '   Allow once',
    '   Always allow in this project',
    ' > Deny',
    ' Up/Down choose, Enter confirms, Esc denies',
  ].map((row) => ` │${row.padEnd(57)}│`),
  ` └${'─'.repeat(57)}┘`,
];

// What breaks this: a dialog drawn to the last column of every row, as ZCode's
// is, read as one long line that no rule knows.
it('reads a dialog whose rows fill the screen, each of which xterm takes for wrapped', async () => {
  const chat = new SessionChat();
  chat.connect(() => {});
  const setPicker = vi.spyOn(chat, 'setPicker');
  const { activity, permission } = chatWatchers({
    chat,
    agent: 'zcode',
    permission: permissionPromptOf('zcode'),
  });
  if (!activity || !permission) throw new Error('a chat over a terminal reads its agent');
  const term = new Terminal({ cols, rows: permissionRows.length, allowProposedApi: true });
  const unbind = [
    bindAgentActivity(term, activity),
    bindPermissionPrompt(term, permission.spec, permission.onPermission),
  ];
  term.write(`\u001b[2J\u001b[H${permissionRows.map((row) => row.padEnd(cols)).join('')}`);
  await vi.advanceTimersByTimeAsync(300);
  expect(term.buffer.active.getLine(2)?.isWrapped).toBe(true);
  expect(chat.snapshot().asking).toBe('open');
  expect(chat.snapshot().permission?.detail).toEqual(['mkdir -p one-dir']);

  // Under a box, a row that starts with no edge of its own.
  const working = [` ╰${'─'.repeat(57)}╯`, '  ⠹ esc to interrupt'];
  term.write(`\u001b[2J\u001b[H${working.map((row) => row.padEnd(cols)).join('')}`);
  await vi.advanceTimersByTimeAsync(300);
  expect(term.buffer.active.getLine(1)?.isWrapped).toBe(true);
  expect(chat.snapshot().activity).not.toBeNull();

  // What its field holds: the Enter that would send words it does not is kept back.
  const edges = (said: string) => ` │ ${said.padEnd(56)}│`;
  const typing = [
    ` ┌─Question 1/1: Colour${'─'.repeat(35)}┐`,
    edges('Other: blu'),
    edges('Type custom answer. Enter accepts, Esc cancels.'),
    ` └${'─'.repeat(57)}┘`,
  ];
  term.write(`\u001b[2J\u001b[H${typing.map((row) => row.padEnd(cols)).join('')}`);
  await vi.advanceTimersByTimeAsync(300);
  const drawn = expect.objectContaining({ field: ['blu'], begun: true });
  expect(setPicker).toHaveBeenLastCalledWith(drawn);
  for (const stop of unbind) stop();
  // Nor is it read off a terminal that closed.
  expect(setPicker).toHaveBeenLastCalledWith(null);
});

// What breaks this: a permission, or a question, missing from the chat for as long
// as the pane stays narrower than it opened, over the cells xterm keeps of the
// wider one.
it('reads what is asked on a screen that got narrower', async () => {
  const chat = new SessionChat();
  chat.connect(() => {});
  const { activity, permission } = chatWatchers({
    chat,
    agent: 'zcode',
    permission: permissionPromptOf('zcode'),
  });
  if (!activity || !permission) throw new Error('a chat over a terminal reads its agent');
  const setPicker = vi.spyOn(chat, 'setPicker');
  const question = [
    ` ┌─Question 1/1: Colour${'─'.repeat(cols - 24)}┐`,
    ...['Which?', '> (*) Red', '  ( ) Blue'].map((row) => ` │ ${row.padEnd(cols - 4)}│`),
    ` └${'─'.repeat(cols - 3)}┘`,
  ];
  const term = new Terminal({ cols: 90, rows: 14, allowProposedApi: true });
  const unbind = [
    bindAgentActivity(term, activity),
    bindPermissionPrompt(term, permission.spec, permission.onPermission),
  ];
  // The alternate screen, whose rows xterm does not cut.
  term.write(`\u001b[?1049h${Array<string>(14).fill('w'.repeat(90)).join('')}`);
  await vi.advanceTimersByTimeAsync(300);
  term.resize(cols, 14);
  const draw = async (rows: string[]) => {
    // Drawn over what was there, as tmux does.
    const blank = Array<string>(term.rows - rows.length).fill('');
    const drawn = [...rows, ...blank].map((row) => row.padEnd(cols));
    term.write(`\u001b[H${drawn.join('\r\n')}`);
    await vi.advanceTimersByTimeAsync(300);
  };
  await draw(question);
  expect(setPicker).toHaveBeenLastCalledWith(expect.objectContaining({ onFirst: true }));
  await draw(permissionRows);
  expect(chat.snapshot().permission?.options).toHaveLength(3);
  for (const stop of unbind) stop();
});

// What breaks this: a row that ends on the screen's last cell read as one with the next.
it('keeps the rows of a dialog apart', async () => {
  const spec = permissionPromptOf('qwen');
  if (!spec) throw new Error('Qwen Code asks');
  const term = new Terminal({ cols: 60, rows: 12, allowProposedApi: true });
  let options: number | undefined;
  const unbind = bindPermissionPrompt(term, spec, (permission) => {
    options = permission?.options.length;
  });
  const dialog = [
    // To the last cell of its row, and not wrapped.
    `   rm -r ${'x'.repeat(51)}`,
    "   Allow execution of: 'rm'?",
    '',
    '   › 1. Yes, allow once',
    '     2. No, suggest changes (esc)',
  ];
  term.write(`${dialog.join('\r\n')}\r\n\r\n  ⠏ Waiting for user confirmation...`);
  await vi.advanceTimersByTimeAsync(300);
  expect(options).toBe(2);
  unbind();
});
