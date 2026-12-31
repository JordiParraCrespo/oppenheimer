import { Duration, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { sessionGroup } from '../domain/session-group.policy';
import {
  foldSessionLog,
  INITIAL_SESSION_FOLD,
  SESSION_EVENT_KINDS,
  type SessionFold,
  type SessionLogEntry,
} from '../domain/session-state.policy';

/**
 * The derived group is the sidebar dot, and it earns a whole vocabulary because a
 * sidebar organised by what needs you is useless if "needs you" means only "failed".
 *
 * Every case goes through the **fold**, not a hand-built input: the group is a
 * function of the row, and the read path cannot hand it an observation the log never
 * recorded. The debounce has a security shape: a caller with no recorded history must
 * not be able to claim a session has been blocked for five minutes.
 */

const NOW = new Date('2026-09-19T12:00:00Z');
const secondsAgo = (seconds: number) =>
  Time.fromDate(NOW).subtract(Duration.seconds(seconds)).toDate();

let seq = 0;
function entry(kind: string, payload: unknown, at: Date): SessionLogEntry {
  seq += 1;
  return { seq, kind, payload, occurredAt: at };
}

const observed = (state: string, at: Date) =>
  entry(SESSION_EVENT_KINDS.AGENT_OBSERVED, { state }, at);

/** A live session: requested, then started. */
function running(...log: SessionLogEntry[]): SessionFold {
  return foldSessionLog([
    entry(SESSION_EVENT_KINDS.REQUESTED, {}, secondsAgo(600)),
    entry(SESSION_EVENT_KINDS.STARTED, {}, secondsAgo(590)),
    ...log,
  ]);
}

describe('the waiting-on-you sources that have a writer', () => {
  it('a failed session', () => {
    expect(sessionGroup(running(entry(SESSION_EVENT_KINDS.FAILED, {}, secondsAgo(5))), NOW)).toBe(
      'waiting-on-you',
    );
  });

  it('an agent whose block a second report confirmed', () => {
    // Two reports: the first records the transition, the second confirms it.
    const fold = running(observed('blocked', secondsAgo(4)), observed('blocked', secondsAgo(1)));
    expect(fold.observedSince).toEqual(secondsAgo(1));
    expect(sessionGroup(fold, NOW)).toBe('waiting-on-you');
  });

  it('a launch that has sat unready for a minute', () => {
    const fold = foldSessionLog([entry(SESSION_EVENT_KINDS.REQUESTED, {}, secondsAgo(61))]);
    expect(sessionGroup(fold, NOW)).toBe('waiting-on-you');
  });

  it('but not a session somebody stopped mid-launch', () => {
    const fold = foldSessionLog([
      entry(SESSION_EVENT_KINDS.REQUESTED, {}, secondsAgo(120)),
      entry(SESSION_EVENT_KINDS.STOPPED, {}, secondsAgo(90)),
    ]);
    expect(sessionGroup(fold, NOW)).toBe('idle');
  });

  it('and not a launch already observed ready', () => {
    const fold = foldSessionLog([
      entry(SESSION_EVENT_KINDS.REQUESTED, {}, secondsAgo(120)),
      observed('idle', secondsAgo(100)),
    ]);
    expect(sessionGroup(fold, NOW)).toBe('idle');
  });
});

describe('the debounce', () => {
  it('claims nothing from a single report, however old the clock says it is', () => {
    // One sighting is not evidence of having been stuck, so the fold leaves
    // `observedSince` null and the group reads zero seconds.
    const fold = running(observed('blocked', secondsAgo(600)));
    expect(fold.observedSince).toBeNull();
    expect(sessionGroup(fold, NOW)).toBe('idle');
  });

  it('fires the moment the second report lands, with no wait on top', () => {
    // The second report is when the person is told; until 2026-11-23 a further
    // 30 s kept a question out of the Inbox for about a minute.
    const fold = running(observed('blocked', secondsAgo(3)), observed('blocked', NOW));
    expect(sessionGroup(fold, NOW)).toBe('waiting-on-you');
  });

  it('accumulates across repeated reports of the same state', () => {
    const fold = running(
      observed('blocked', secondsAgo(300)),
      observed('blocked', secondsAgo(200)),
      observed('blocked', secondsAgo(5)),
    );
    // The transition is what is measured from, not the latest heartbeat.
    expect(fold.observedSince).toEqual(secondsAgo(200));
    expect(sessionGroup(fold, NOW)).toBe('waiting-on-you');
  });

  it('resets when the agent reports something else', () => {
    const fold = running(
      observed('blocked', secondsAgo(300)),
      observed('blocked', secondsAgo(200)),
      observed('working', secondsAgo(100)),
      observed('blocked', secondsAgo(2)),
    );
    expect(fold.observedSince).toBeNull();
    expect(sessionGroup(fold, NOW)).toBe('idle');
  });

  it('ignores an observation the fold does not recognise', () => {
    const fold = running(observed('panicking', secondsAgo(500)));
    expect(fold.lastObservedState).toBeNull();
  });
});

describe('the rest of the vocabulary', () => {
  it('reports working while the agent says it is', () => {
    expect(sessionGroup(running(observed('working', secondsAgo(3))), NOW)).toBe('working');
  });

  it('reports ready-for-review from a hash comparison, not a read receipt', () => {
    const fold = running(
      observed('done', secondsAgo(10)),
      entry(SESSION_EVENT_KINDS.REPORT_PUBLISHED, { hash: 'abc' }, secondsAgo(9)),
    );
    expect(sessionGroup(fold, NOW)).toBe('ready-for-review');
  });

  it('falls back to idle once the report has been read', () => {
    const fold = running(
      entry(SESSION_EVENT_KINDS.REPORT_PUBLISHED, { hash: 'abc' }, secondsAgo(9)),
      entry(SESSION_EVENT_KINDS.REPORT_ACKNOWLEDGED, { hash: 'abc' }, secondsAgo(8)),
    );
    expect(sessionGroup(fold, NOW)).toBe('idle');
  });

  it('reports ready-for-review again when a newer report arrives', () => {
    const fold = running(
      entry(SESSION_EVENT_KINDS.REPORT_PUBLISHED, { hash: 'abc' }, secondsAgo(9)),
      entry(SESSION_EVENT_KINDS.REPORT_ACKNOWLEDGED, { hash: 'abc' }, secondsAgo(8)),
      entry(SESSION_EVENT_KINDS.REPORT_PUBLISHED, { hash: 'def' }, secondsAgo(7)),
    );
    expect(sessionGroup(fold, NOW)).toBe('ready-for-review');
  });

  it('reports resolved for a closed session whatever else is true of it', () => {
    const fold = running(
      observed('blocked', secondsAgo(600)),
      observed('blocked', secondsAgo(500)),
      entry(SESSION_EVENT_KINDS.CLOSED, {}, secondsAgo(4)),
    );
    expect(sessionGroup(fold, NOW)).toBe('resolved');
  });

  it('reports idle for a session nothing has said anything about', () => {
    expect(sessionGroup({ ...INITIAL_SESSION_FOLD, lastEventAt: secondsAgo(5) }, NOW)).toBe('idle');
  });
});

/**
 * The sidebar's blue dot: a turn that ends is ready for review until somebody opens
 * the session. Nothing wrote a report before, so no session ever turned blue.
 */
describe('a turn that ends', () => {
  const ackOf = (fold: SessionFold) =>
    entry(SESSION_EVENT_KINDS.REPORT_ACKNOWLEDGED, { hash: fold.reportHash }, secondsAgo(4));

  it('is ready for review once the agent goes from working to its prompt', () => {
    for (const end of ['idle', 'done']) {
      const fold = running(observed('working', secondsAgo(30)), observed(end, secondsAgo(5)));
      expect(sessionGroup(fold, NOW)).toBe('ready-for-review');
    }
  });

  it('is ready for review after a question the agent asked was answered and it finished', () => {
    const fold = running(observed('blocked', secondsAgo(30)), observed('done', secondsAgo(5)));
    expect(sessionGroup(fold, NOW)).toBe('ready-for-review');
  });

  it('is not one when the agent merely loads to its prompt', () => {
    expect(sessionGroup(running(observed('idle', secondsAgo(5))), NOW)).toBe('idle');
    const loading = running(observed('unknown', secondsAgo(30)), observed('idle', secondsAgo(5)));
    expect(sessionGroup(loading, NOW)).toBe('idle');
  });

  it('stays read across the heartbeats that repeat its end', () => {
    const ended = [observed('working', secondsAgo(30)), observed('done', secondsAgo(6))];
    const read = running(...ended, ackOf(running(...ended)), observed('done', secondsAgo(2)));
    expect(sessionGroup(read, NOW)).toBe('idle');
  });

  // The Inbox times its reminder from the turn's end, read or not: a read, or
  // a heartbeat repeating the end, must not move it.
  it('keeps when the turn ended across the read and the heartbeats after it', () => {
    const ended = [observed('working', secondsAgo(30)), observed('done', secondsAgo(6))];
    const read = running(...ended, ackOf(running(...ended)), observed('done', secondsAgo(2)));
    expect(read.reportAt).toEqual(secondsAgo(6));
  });

  it('is ready for review again when the next turn ends, after the last was read', () => {
    const first = [observed('working', secondsAgo(60)), observed('done', secondsAgo(50))];
    const fold = running(
      ...first,
      ackOf(running(...first)),
      observed('working', secondsAgo(20)),
      observed('idle', secondsAgo(3)),
    );
    expect(sessionGroup(fold, NOW)).toBe('ready-for-review');
  });
});

describe('precedence', () => {
  it('lets a thirty-second block outrank a report nobody has read', () => {
    // A correctness rule: what needs you now beats what is merely finished.
    const fold = running(
      entry(SESSION_EVENT_KINDS.REPORT_PUBLISHED, { hash: 'abc' }, secondsAgo(200)),
      observed('blocked', secondsAgo(180)),
      observed('blocked', secondsAgo(60)),
    );
    expect(sessionGroup(fold, NOW)).toBe('waiting-on-you');
  });
});
