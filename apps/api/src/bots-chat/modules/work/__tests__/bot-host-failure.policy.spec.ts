import { describe, expect, it } from 'vitest';
import { hostFailure } from '../domain/hosts/bot-host-failure.policy';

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
      'the browser is off',
      'studio refused: the browser is off',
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
    expect(hostFailure(outcome, 'studio', refusal)).toEqual({ kind: 'failed', reason });
  });

  it('has nothing to say of a host that answered', () => {
    expect(hostFailure({ kind: 'page' }, 'studio')).toBeNull();
  });
});
