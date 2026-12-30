import { SessionChat } from '@oppenheimer/frontend-consumer';
import { stopOf } from '@oppenheimer/shared/agents';
import { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bindAgentActivity } from '../session-terminal/lib/agent-activity';
import { bindFeedbackDraft } from '../session-terminal/lib/feedback-draft';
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
