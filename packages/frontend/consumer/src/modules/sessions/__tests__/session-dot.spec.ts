// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { sessionEntity } from '../../../testing';
import { sessionDotOf } from '../session-state-word';

/**
 * A session's dot is one rule for the console and the phone. What breaks
 * this: each deciding for itself again, so a session ready for review is
 * green on one and grey on the other, or a dot that argues with the word
 * beside it (a stopped session drawn as waiting on you).
 */
describe('sessionDotOf', () => {
  it('says a session is ready for review, waiting or at work', () => {
    expect(sessionDotOf(sessionEntity({ state: 'ready-for-review' }))).toBe('ready');
    expect(sessionDotOf(sessionEntity({ state: 'waiting-on-you' }))).toBe('waiting');
    expect(sessionDotOf(sessionEntity({ state: 'working' }))).toBe('running');
  });

  it('is idle once stopped, whatever its group still says', () => {
    expect(sessionDotOf(sessionEntity({ state: 'waiting-on-you', stoppedAt: new Date() }))).toBe(
      'idle',
    );
  });

  it('fails on a start that failed and on a delete the host refused', () => {
    expect(sessionDotOf(sessionEntity({ state: 'waiting-on-you', lifecycle: 'failed' }))).toBe(
      'failed',
    );
    expect(
      sessionDotOf(
        sessionEntity({ state: 'waiting-on-you', closeRefusal: { code: 'GIT_003', detail: null } }),
      ),
    ).toBe('failed');
  });
});
