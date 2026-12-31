import { testId } from '../../../../__tests__/ids.spec-support';
import {
  sessionWaitAnswer,
  sessionWaitOutcome,
  waitViewOf,
} from '../domain/sessions/bot-session-wait.policy';

/**
 * When a bot's in-turn wait on a session is over. What
 * breaks this: a wait that keeps going after the task asked for input or
 * ended, or one that stops on a task still running; an answer that reads as
 * done when the time simply ran out.
 */
const view = (state: string | null, resolved = false) => ({
  resolved,
  latestTurn: state === null ? null : { seq: 3, state },
});

describe('sessionWaitOutcome', () => {
  it('settles on the states a watch wakes for, and on a closed session', () => {
    expect(sessionWaitOutcome(view('requires_action'))).toEqual({
      settled: true,
      state: 'requires_action',
      turnSeq: 3,
    });
    expect(sessionWaitOutcome(view('completed'))).toMatchObject({ settled: true });
    expect(sessionWaitOutcome(view('failed'))).toMatchObject({ settled: true });
    expect(sessionWaitOutcome(view('in_progress', true))).toMatchObject({
      settled: true,
      state: 'resolved',
    });
  });

  it('keeps waiting while the task is queued or running, or there is none yet', () => {
    expect(sessionWaitOutcome(view('in_progress'))).toEqual({ settled: false });
    expect(sessionWaitOutcome(view('queued'))).toEqual({ settled: false });
    expect(sessionWaitOutcome(view(null))).toEqual({ settled: false });
  });
});

describe('sessionWaitAnswer', () => {
  it('says the time ran out rather than that the task ended', () => {
    expect(sessionWaitAnswer(testId('s-1'), { settled: false }, 60)).toMatch(
      /still working after 60s/,
    );
    expect(
      sessionWaitAnswer(testId('s-1'), { settled: true, state: 'completed', turnSeq: 3 }, 12),
    ).toMatch(/finished its task \(after 12s\)/);
  });
});

describe('waitViewOf', () => {
  it('waits on the session’s latest task, or its close', () => {
    expect(waitViewOf({ isResolved: true, latestTurn: null })).toEqual({
      resolved: true,
      latestTurn: null,
    });
    expect(waitViewOf({ isResolved: false, latestTurn: { seq: 2, state: 'failed' } })).toEqual({
      resolved: false,
      latestTurn: { seq: 2, state: 'failed' },
    });
  });
});
