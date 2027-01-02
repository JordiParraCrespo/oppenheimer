import { SessionChat } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { elapsedOf } from '../lib/chat-view';

/**
 * What the chat view says of a turn: the header's clock the way people say it.
 */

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

describe('the turn header', () => {
  it('says how long the turn ran, as people say it', () => {
    expect(elapsedOf(turnOf([{ type: 'text', text: 'ok' }]))).toBe('1m 13s');
    // The hours a turn sat settled before the host woke its agent are not work.
    expect(elapsedOf({ ...turnOf([{ type: 'text', text: 'ok' }]), idleMs: 60_000 })).toBe('13s');
    expect(elapsedOf({ ...turnOf([{ type: 'text', text: 'ok' }]), startedAt: null })).toBeNull();
    expect(elapsedOf({ ...turnOf([{ type: 'text', text: 'ok' }]), lastAt: null })).toBeNull();
  });

  // Regression: an agent that stamps a step when it begins said "Worked for 0s".
  it('gives no time to a turn whose lines span less than a second', () => {
    const turn = turnOf([{ type: 'text', text: 'ok' }]);
    const lasting = (ms: number) => ({
      ...turn,
      lastAt: new Date((turn.startedAt?.getTime() ?? 0) + ms),
    });
    expect(elapsedOf(lasting(0))).toBeNull();
    expect(elapsedOf(lasting(999))).toBeNull();
    expect(elapsedOf(lasting(1000))).toBe('1s');
  });
});
