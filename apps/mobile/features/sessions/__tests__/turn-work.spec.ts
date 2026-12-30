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

  // Read off the first and last lines alone, a turn a background task woke an
  // hour later had "worked" the hour too.
  it('leaves out the time nobody worked before a task woke the agent', () => {
    const line = (type: 'user' | 'assistant', uuid: string, at: string, content: unknown) =>
      JSON.stringify({
        type,
        uuid,
        timestamp: `2026-12-30T${at}.000Z`,
        message: { role: type, content },
      });
    const chat = new SessionChat();
    chat.apply({
      reset: true,
      history: 'end',
      entries: [
        line('user', 'u1', '09:00:00', 'Start the build'),
        line('assistant', 'a1', '09:00:05', [
          { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'pnpm build' } },
        ]),
        line('user', 'r1', '09:00:06', [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }]),
        line('assistant', 'a2', '09:00:10', [{ type: 'text', text: 'It is building.' }]),
        line(
          'user',
          'n1',
          '10:00:00',
          '<task-notification><status>completed</status></task-notification>',
        ),
        line('assistant', 'a3', '10:00:05', [{ type: 'text', text: 'Built.' }]),
      ],
    });
    const turn = chat.snapshot().turns[0];
    expect(turn && workOf(turn)).toEqual({ steps: 1, ms: 15_000 });
  });
});
