import { describe, expect, it } from 'vitest';
import { toTerminalDriveRequest } from '../sessions/bot-terminal-request.factory';

describe('toTerminalDriveRequest', () => {
  it('sends only what the bot gave, with the wait defaulted', () => {
    expect(toTerminalDriveRequest({ text: 'ls', keys: ['Enter'] })).toEqual({
      text: 'ls',
      keys: ['Enter'],
      waitSeconds: 2,
    });
    expect(
      toTerminalDriveRequest({
        text: '',
        keys: [],
        wait_for: '\\$ $',
        wait_seconds: 9,
        history: 50,
      }),
    ).toEqual({
      waitFor: '\\$ $',
      waitSeconds: 9,
      history: 50,
    });
  });
});
