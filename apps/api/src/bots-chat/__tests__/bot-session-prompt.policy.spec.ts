import { describe, expect, it } from 'vitest';
import { readAfterHint, sentTurnOf } from '../domain/sessions/bot-session-prompt.policy';

/** What a bot is told after it typed into a session: the task its words land in, and where to read on. */

describe('sentTurnOf', () => {
  // What breaks this: send_to_session watching a task its prompt did not
  // open, so the bot waits for a wake that never comes.
  it('is the next task after a finished one, the live one it joins, or the first', () => {
    expect(sentTurnOf({ seq: 2, state: 'completed' })).toBe(3);
    expect(sentTurnOf({ seq: 2, state: 'in_progress' })).toBe(2);
    expect(sentTurnOf(null)).toBe(1);
  });
});

describe('readAfterHint', () => {
  it('ends with where its log was, the first entry included, or with nothing', () => {
    expect(readAfterHint(0)).toBe(
      ' Its log was at entry 0: sessions_read with after_seq 0 reads only what followed.',
    );
    expect(readAfterHint(undefined)).toBe('');
  });
});
