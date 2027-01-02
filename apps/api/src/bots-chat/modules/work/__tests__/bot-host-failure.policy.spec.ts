import { describe, expect, it } from 'vitest';
import { causeOf } from '../../../domain/messages/bot-step-cause.policy';
import { hostFailure, refusalIn } from '../domain/hosts/bot-host-failure.policy';

/**
 * Why a host did not do what a bot asked, as the person reads it under the
 * call. What breaks it: a host that failed or went quiet after the work read
 * as having refused it, so the person asks for the push a second time.
 */
describe('hostFailure', () => {
  it.each([
    ['is offline', { kind: 'host_offline' }, undefined, 'studio is offline'],
    [
      'has an old runner',
      { kind: 'not_supported' },
      undefined,
      'The runner on studio is too old for this',
    ],
    [
      'went quiet',
      { kind: 'timed_out' },
      undefined,
      'studio did not answer in time; it may have done it',
    ],
    [
      'refused',
      { kind: 'failed', code: 'BROWSER_001', detail: 'raw' },
      causeOf('BROWSER_001'),
      'studio refused: browsers for bots are switched off on this host',
    ],
    [
      'failed with words of its own',
      { kind: 'failed', code: 'BROWSER_004', detail: 'the page crashed' },
      undefined,
      'It may have been done, but studio failed: the page crashed',
    ],
    [
      'failed with a code alone',
      { kind: 'failed', code: 'UNEXPECTED_REPLY' },
      undefined,
      'It may have been done, but studio failed: UNEXPECTED_REPLY',
    ],
  ])('says so for a host that %s', (_, outcome, refusal, reason) => {
    expect(hostFailure(outcome, 'studio', refusal)).toMatchObject({ kind: 'failed', reason });
  });

  // What breaks this: a Spanish console with nothing but the English words to show.
  it('names the refusal apart from the host, for a client that says it in its own language', () => {
    const outcome = { kind: 'failed', code: 'BROWSER_001' };
    expect(hostFailure(outcome, 'studio', causeOf('BROWSER_001'))?.cause).toEqual({
      code: 'hostRefused',
      values: { host: 'studio' },
      because: { code: 'BROWSER_001', values: {} },
    });
  });

  it.each([
    [{ kind: 'host_offline' }, 'The session’s host is offline'],
    [{ kind: 'not_supported' }, 'The runner on the session’s host is too old for this'],
    [{ kind: 'timed_out' }, 'The session’s host did not answer in time; it may have done it'],
    [
      { kind: 'failed', code: 'X', detail: 'it broke' },
      'It may have been done, but the session’s host failed: it broke',
    ],
  ])('says %j of a host it cannot name', (outcome, reason) => {
    expect(hostFailure(outcome, null)?.reason).toBe(reason);
  });

  // What breaks this: a line that starts in lower case, or a refusal no host made.
  it('says a refusal alone, by nobody, when there is no host to name', () => {
    const outcome = { kind: 'failed', code: 'EXEC_007' };
    expect(hostFailure(outcome, null, causeOf('EXEC_007'))?.reason).toBe(
      'Not done: that session is not a blank terminal',
    );
  });

  // What breaks this: any text a host sends, an object's own names among them, read as a refusal.
  it.each(['constructor', 'EXEC_099', undefined])('knows no refusal in %s', (code) => {
    expect(refusalIn({ EXEC_001: { meaning: 'off' } }, { kind: 'failed', code })).toBeUndefined();
  });

  it('has nothing to say of a host that answered', () => {
    expect(hostFailure({ kind: 'page' }, 'studio')).toBeNull();
  });
});
