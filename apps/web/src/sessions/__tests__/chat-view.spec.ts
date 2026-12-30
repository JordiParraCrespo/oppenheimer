import { SessionChat } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { echoTranslator } from '@/__tests__/support/echo-translator';
import { elapsedOf, summaryOf } from '../lib/chat-view';

/**
 * What the chat view says of a turn: a group of calls as a verb summary, and
 * the header's clock the way people say it.
 */

const tool = (id: string, name: string, input: Record<string, unknown> = {}) => ({
  type: 'tool_use',
  id,
  name,
  input,
});

function turnOf(content: unknown[]) {
  const chat = new SessionChat();
  chat.apply({
    reset: true,
    entries: [
      JSON.stringify({
        type: 'user',
        uuid: 'u',
        timestamp: '2026-10-21T09:00:00.000Z',
        message: { role: 'user', content: 'Go' },
      }),
      JSON.stringify({
        type: 'assistant',
        uuid: 'a',
        timestamp: '2026-10-21T09:01:13.000Z',
        message: { role: 'assistant', model: 'claude-sonnet-5-5', content },
      }),
    ],
  });
  const turn = chat.snapshot().turns[0];
  if (!turn) throw new Error('no turn');
  return turn;
}

const t = echoTranslator((key, values) => `${key.split('.').at(-1)}×${values?.count}`);

describe('summaryOf', () => {
  it('counts the calls by verb, looked-at before changed', () => {
    const turn = turnOf([
      tool('1', 'Bash', { command: 'ls' }),
      tool('2', 'Edit', { file_path: 'a' }),
      tool('3', 'Read', { file_path: 'a' }),
      tool('4', 'Read', { file_path: 'b' }),
    ]);
    const calls = turn.steps.flatMap((step) => (step.kind === 'tool' ? [step.call] : []));
    expect(summaryOf(calls, t)).toBe('Read×2, edit×1, command×1');
  });
});

describe('the turn header', () => {
  it('says how long the turn ran, as people say it', () => {
    expect(elapsedOf(turnOf([{ type: 'text', text: 'ok' }]))).toBe('1m 13s');
    // The hours a turn sat settled before the host woke its agent are not work.
    expect(elapsedOf({ ...turnOf([{ type: 'text', text: 'ok' }]), idleMs: 60_000 })).toBe('13s');
    expect(elapsedOf({ ...turnOf([{ type: 'text', text: 'ok' }]), startedAt: null })).toBeNull();
    expect(elapsedOf({ ...turnOf([{ type: 'text', text: 'ok' }]), lastAt: null })).toBeNull();
  });
});
