import { describe, expect, it } from 'vitest';
import { isChannelStop, isLateChannelMessage } from '../channel-safety.js';

describe('isChannelStop', () => {
  it.each([
    'STOP',
    'Stop.',
    'please stop messaging me',
    "Don't message me!",
    'Deja de escribirme, por favor',
    'No me escribas más 🙏',
    'déjame en paz',
  ])('takes %j as a stop, so the contact is not written to again', (text) => {
    expect(isChannelStop(text)).toBe(true);
  });

  it.each(['stop by tomorrow?', 'cancel', 'can you stop the order', 'para mañana', 'ok', ''])(
    'leaves %j alone: a message that only contains a stop word is someone talking',
    (text) => {
      expect(isChannelStop(text)).toBe(false);
    },
  );
});

describe('isLateChannelMessage', () => {
  const at = new Date('2026-11-28T10:00:00Z');

  it('answers a message a host held for a minute: a restart is not a backlog', () => {
    expect(isLateChannelMessage(new Date('2026-11-28T09:59:00Z'), at)).toBe(false);
  });

  it('keeps a message sent an hour before it arrived as context only', () => {
    expect(isLateChannelMessage(new Date('2026-11-28T09:00:00Z'), at)).toBe(true);
  });
});
