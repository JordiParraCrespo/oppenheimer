import { SessionChat } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { workOf } from '../lib/turn-work';

describe('how long a turn worked, on the phone', () => {
  // Counted from when the message was sent, "Worked for" took in the run of
  // the tool the agent was on, which is the turn before's.
  it('counts a message sent while the agent worked from when it was taken', () => {
    const line = (type: 'user' | 'assistant', uuid: string, at: string, content: unknown) =>
      JSON.stringify({
        type,
        uuid,
        timestamp: `2026-12-30T00:${at}.000Z`,
        message: { role: type, content },
      });
    const call = (id: string) => [{ type: 'tool_use', id, name: 'Bash', input: { command: 'ls' } }];
    const result = (id: string) => [{ type: 'tool_result', tool_use_id: id, content: 'ok' }];
    const chat = new SessionChat();
    chat.apply({
      reset: true,
      history: 'end',
      entries: [
        line('user', 'u1', '00:00', 'Run the slow job'),
        line('assistant', 'a1', '00:05', call('t1')),
        line('user', 'r1', '10:00', result('t1')),
        line('user', 'u2', '00:15', 'And list the folder'),
        line('assistant', 'a2', '10:05', call('t2')),
        line('user', 'r2', '10:07', result('t2')),
        line('assistant', 'a3', '10:10', [{ type: 'text', text: 'Done.' }]),
      ],
    });
    const turn = chat.snapshot().turns[1];
    expect(turn && workOf(turn)).toEqual({ steps: 1, ms: 10_000 });
  });
});
