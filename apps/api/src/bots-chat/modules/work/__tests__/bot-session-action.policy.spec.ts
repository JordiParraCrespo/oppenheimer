import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  sessionActionAnswer,
  sessionActionFailure,
} from '../domain/sessions/bot-session-action.policy';

/**
 * What a bot is told of a stop, a restart or a close, and what the person's
 * chat marks as failed. What breaks it: an action still owed told as done, or
 * a restart nobody will send again drawn as done.
 */

describe('what a stop, a restart or a close answers', () => {
  it.each([
    [
      'stop',
      'Session s1 is stopped.',
      'Asked session s1 to stop. It stops once its host hears it; get_session shows when it has.',
      "Session s1's host is offline, so the stop did not reach it and is not sent again. When the host is back, check with get_session and call stop_session again if its agent still runs.",
    ],
    [
      'restart',
      'Session s1 is restarted.',
      'Asked session s1 to restart. It is back once its host brings the terminal up, usually within a minute: get_session shows it no longer stopped; send your prompt then, not before.',
      "Session s1's host is offline, so the restart did not reach it and is not sent again. When the host is back (list_hosts), call restart_session again.",
    ],
    [
      'close',
      'Session s1 is closed.',
      'Asked session s1 to close. It closes once its host hears it; get_session shows when it has, or why the host refused.',
      'Asked session s1 to close. Its host is offline: the close is sent when it comes back. It closes once its host hears it; get_session shows when it has, or why the host refused.',
    ],
  ] as const)('tells a %s done here from one sent and one its host missed', (verb, ...answers) => {
    const answer = (doneHere: boolean, hints: string[]) =>
      sessionActionAnswer({ verb, sessionId: testId('s1'), hints, doneHere });
    const [done, sent, offline] = answers;
    expect(answer(true, ['host_offline'])).toBe(done);
    expect(answer(false, ['something_else'])).toBe(sent);
    expect(answer(false, ['host_offline'])).toBe(offline);
  });

  it('fails for the chat only a restart its host never heard, which is not sent again', () => {
    const failure = (verb: 'stop' | 'restart' | 'close', ...hints: string[]) =>
      sessionActionFailure({ verb, hints, startOwed: false });
    expect(failure('restart', 'host_offline')?.reason).toBe('The session’s host is offline');
    expect(failure('restart')).toBeNull();
    // Its host had not started it yet, and launches it when it is back.
    const owed = { verb: 'restart', hints: ['host_offline'], startOwed: true } as const;
    expect(sessionActionFailure(owed)).toBeNull();
    expect(failure('stop', 'host_offline')).toBeNull();
    expect(failure('close', 'host_offline')).toBeNull();
  });
});
