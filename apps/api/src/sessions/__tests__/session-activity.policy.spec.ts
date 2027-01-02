import { Duration } from '@oppenheimer/backend-core';
import { testId } from '../../__tests__/ids.spec-support';
import {
  type ActivityEvent,
  type ActivitySession,
  type ActivityWindow,
  quantile,
  sessionActivityReport,
} from '../domain/activity/session-activity.policy';

const at = (iso: string) => Date.parse(iso);
const observed = (iso: string, state: string): ActivityEvent => ({
  kind: 'agent.observed',
  at: at(iso),
  state,
  pull: null,
});
const event = (iso: string, kind: string, pull: string | null = null): ActivityEvent => ({
  kind,
  at: at(iso),
  state: null,
  pull,
});

const session = (
  events: ActivityEvent[],
  over: Partial<ActivitySession> = {},
): ActivitySession => ({
  sessionId: testId('s1'),
  projectId: testId('p1'),
  hostId: testId('h1'),
  agent: 'claude-code',
  place: 'worktree',
  origin: 'person',
  createdAt: at('2026-11-20T00:00:00Z'),
  endedAt: null,
  events,
  ...over,
});

/** Two days in UTC, read the evening after they end. */
const utc: ActivityWindow = {
  days: ['2026-12-01', '2026-12-02'],
  timeZone: 'UTC',
  start: at('2026-12-01T00:00:00Z'),
  end: at('2026-12-03T00:00:00Z'),
  now: at('2026-12-05T00:00:00Z'),
};

/**
 * How long agents worked and waited on the person, from their observed
 * states. Regression: a heartbeat restarting a wait, an open span counted
 * past now, time before the range counted in it, days cut at UTC midnight
 * for a reader elsewhere, or a session nobody observed drawn as zero.
 */
describe('sessionActivityReport', () => {
  it('counts a span still open up to now, not to the end of the range', () => {
    const window = { ...utc, now: at('2026-12-02T12:00:00Z') };
    const report = sessionActivityReport(
      [session([observed('2026-12-02T10:00:00Z', 'working')])],
      window,
    );
    expect(report.rows[0]?.workingSeconds).toBe(7200);
    expect(report.workingByDay).toEqual([0, 7200]);
  });

  it('cuts a wait across midnight at the reader’s midnight, and books its answer on the day it began', () => {
    // Madrid is an hour ahead in December: 23:30 there is 22:30 UTC.
    const madrid: ActivityWindow = {
      ...utc,
      timeZone: 'Europe/Madrid',
      start: at('2026-11-30T23:00:00Z'),
      end: at('2026-12-02T23:00:00Z'),
    };
    const report = sessionActivityReport(
      [
        session([
          observed('2026-12-01T22:30:00Z', 'blocked'),
          observed('2026-12-01T23:45:00Z', 'working'),
          event('2026-12-02T00:00:00Z', 'session.stopped'),
        ]),
      ],
      madrid,
    );
    expect(report.blockedByDay).toEqual([1800, 2700]);
    expect(report.waitingByDay[0]).toEqual({ medianSeconds: 4500, p75Seconds: 4500, answers: 1 });
    expect(report.waitingByDay[1]?.answers).toBe(0);
    expect(report.slowestHour).toBeNull();
  });

  it('counts a wait begun before the range from the range’s start, and takes it as no answer', () => {
    const report = sessionActivityReport(
      [
        session([
          observed('2026-11-30T20:00:00Z', 'blocked'),
          observed('2026-12-01T00:10:00Z', 'working'),
          event('2026-12-01T01:00:00Z', 'session.stopped'),
        ]),
      ],
      utc,
    );
    expect(report.rows[0]?.blockedSeconds).toBe(600);
    expect(report.rows[0]?.workingSeconds).toBe(3000);
    expect(report.answers.count).toBe(0);
  });

  it('keeps a wait through a repeated state, and no answer when the agent went idle first', () => {
    const report = sessionActivityReport(
      [
        session([
          observed('2026-12-01T10:00:00Z', 'blocked'),
          observed('2026-12-01T10:05:00Z', 'blocked'),
          observed('2026-12-01T10:10:00Z', 'working'),
          observed('2026-12-01T10:20:00Z', 'blocked'),
          observed('2026-12-01T10:30:00Z', 'done'),
          observed('2026-12-01T10:40:00Z', 'working'),
          event('2026-12-01T11:00:00Z', 'session.stopped'),
        ]),
      ],
      utc,
    );
    expect(report.answers).toEqual({ medianSeconds: 600, p75Seconds: 600, count: 1 });
    expect(report.rows[0]).toMatchObject({
      workingSeconds: 1800,
      blockedSeconds: 1200,
      idleSeconds: 600,
    });
  });

  it('ends a span when the agent stops, and counts nothing while it is loading', () => {
    const report = sessionActivityReport(
      [
        session([
          observed('2026-12-01T10:00:00Z', 'working'),
          event('2026-12-01T10:30:00Z', 'session.stopped'),
          event('2026-12-01T12:00:00Z', 'session.restarted'),
          observed('2026-12-01T12:00:00Z', 'unknown'),
          observed('2026-12-01T12:10:00Z', 'idle'),
          event('2026-12-01T12:20:00Z', 'session.closed'),
        ]),
      ],
      utc,
    );
    expect(report.rows[0]).toMatchObject({
      workingSeconds: 1800,
      idleSeconds: 600,
      blockedSeconds: 0,
      restarts: 1,
    });
  });

  // A cancelled cloud run writes its stop, then the agent at its prompt, at
  // the same instant. Regression: that idle opened a span nothing ended, so a
  // stopped session sat idle from the cancel to now.
  it('opens no span on a state observed after a stop, a failure or a close, until it starts again', () => {
    const report = sessionActivityReport(
      [
        session(
          [
            observed('2026-12-01T10:00:00Z', 'working'),
            event('2026-12-01T11:00:00Z', 'session.stopped'),
            observed('2026-12-01T11:00:00Z', 'idle'),
          ],
          { sessionId: testId('stopped') },
        ),
        session(
          [
            observed('2026-12-01T10:00:00Z', 'working'),
            event('2026-12-01T11:00:00Z', 'session.failed'),
            observed('2026-12-01T11:00:00Z', 'idle'),
          ],
          { sessionId: testId('failed') },
        ),
        session(
          [
            observed('2026-12-01T10:00:00Z', 'working'),
            event('2026-12-01T11:00:00Z', 'session.closed'),
            observed('2026-12-01T11:00:00Z', 'idle'),
            event('2026-12-01T12:00:00Z', 'session.restarted'),
            observed('2026-12-01T12:00:00Z', 'working'),
          ],
          { sessionId: testId('closed') },
        ),
        session(
          [
            event('2026-12-01T09:00:00Z', 'session.stopped'),
            observed('2026-12-01T09:00:00Z', 'idle'),
            event('2026-12-01T10:00:00Z', 'session.started'),
            observed('2026-12-01T10:00:00Z', 'working'),
            event('2026-12-01T10:30:00Z', 'session.stopped'),
          ],
          { sessionId: testId('resumed') },
        ),
      ],
      utc,
    );
    for (const id of ['stopped', 'failed', 'closed']) {
      expect(report.rows.find((row) => row.sessionId === id)).toMatchObject({
        workingSeconds: 3600,
        idleSeconds: 0,
      });
    }
    expect(report.rows.find((row) => row.sessionId === 'resumed')).toMatchObject({
      workingSeconds: 1800,
      idleSeconds: 0,
    });
  });

  it('draws a stopped session whose only state came after the stop as not measured', () => {
    const report = sessionActivityReport(
      [
        session([
          event('2026-11-30T20:00:00Z', 'session.stopped'),
          observed('2026-12-01T10:00:00Z', 'idle'),
        ]),
      ],
      utc,
    );
    expect(report.rows[0]).toMatchObject({ workingSeconds: null, idleSeconds: null });
    expect(report.idleByDay).toEqual([0, 0]);
  });

  it('draws a session no state was observed for as not measured, not as zero', () => {
    const report = sessionActivityReport(
      [session([event('2026-12-01T10:00:00Z', 'session.requested')])],
      utc,
    );
    expect(report.rows[0]).toMatchObject({
      workingSeconds: null,
      blockedSeconds: null,
      idleSeconds: null,
    });
  });

  it('counts a failure before the agent ran as a failed start, and one after as none', () => {
    const report = sessionActivityReport(
      [
        session(
          [
            event('2026-12-01T09:00:00Z', 'session.requested'),
            event('2026-12-01T09:01:00Z', 'session.failed'),
          ],
          { sessionId: testId('a'), createdAt: at('2026-12-01T09:00:00Z'), origin: 'automation' },
        ),
        session(
          [
            event('2026-12-02T09:00:00Z', 'session.requested'),
            event('2026-12-02T09:01:00Z', 'session.started'),
            observed('2026-12-02T09:02:00Z', 'working'),
            event('2026-12-02T09:30:00Z', 'session.failed'),
          ],
          { sessionId: testId('b'), createdAt: at('2026-12-02T09:00:00Z') },
        ),
      ],
      utc,
    );
    expect(report.rows.map((row) => row.failedStarts)).toEqual([1, 0]);
    expect(report.startsByDay.automation).toEqual([1, 0]);
    expect(report.startsByDay.person).toEqual([0, 1]);
    expect(report.startsByDay.failed).toEqual([1, 0]);
    expect(report.agents).toEqual([{ agent: 'claude-code', started: 2, failed: 1 }]);
  });

  // The runner reports `session.started` once the terminal exists, before
  // the clone, the worktree and the agent's launch. Regression: a start that
  // failed after its terminal was made counted as a run that failed, so no
  // failed-start figure saw it.
  it('counts a failure before the agent was seen running as a failed start, terminal or not', () => {
    const report = sessionActivityReport(
      [
        session(
          [
            event('2026-12-01T09:00:00Z', 'session.requested'),
            event('2026-12-01T09:00:01Z', 'session.started'),
            event('2026-12-01T09:00:30Z', 'session.failed'),
          ],
          { sessionId: testId('terminal-only'), createdAt: at('2026-12-01T09:00:00Z') },
        ),
        session(
          [
            event('2026-12-01T09:00:00Z', 'session.requested'),
            event('2026-12-01T09:00:01Z', 'session.started'),
            observed('2026-12-01T09:00:20Z', 'unknown'),
            event('2026-12-01T09:00:30Z', 'session.failed'),
          ],
          { sessionId: testId('loading'), createdAt: at('2026-12-01T09:00:00Z') },
        ),
        session(
          [
            event('2026-12-01T09:00:00Z', 'session.requested'),
            event('2026-12-01T09:00:01Z', 'session.started'),
            observed('2026-12-01T09:00:20Z', 'working'),
            event('2026-12-01T09:30:00Z', 'session.failed'),
          ],
          { sessionId: testId('ran'), createdAt: at('2026-12-01T09:00:00Z') },
        ),
        session(
          [
            event('2026-11-30T23:00:00Z', 'session.started'),
            event('2026-12-01T00:10:00Z', 'session.failed'),
          ],
          { sessionId: testId('begun-before'), createdAt: at('2026-11-30T22:59:00Z') },
        ),
      ],
      utc,
    );
    expect(report.rows.map((row) => [row.sessionId, row.failedStarts])).toEqual([
      ['terminal-only', 1],
      ['loading', 1],
      ['ran', 0],
      ['begun-before', 1],
    ]);
    expect(report.startsByDay.failed).toEqual([3, 0]);
  });

  it('judges each attempt after a retry on its own agent, not an earlier one', () => {
    const report = sessionActivityReport(
      [
        session(
          [
            event('2026-12-01T09:00:00Z', 'session.requested'),
            event('2026-12-01T09:00:01Z', 'session.started'),
            event('2026-12-01T09:00:30Z', 'session.failed'),
            event('2026-12-01T09:05:00Z', 'session.retry_requested'),
            event('2026-12-01T09:05:01Z', 'session.started'),
            observed('2026-12-01T09:05:20Z', 'working'),
            event('2026-12-01T10:00:00Z', 'session.failed'),
          ],
          { sessionId: testId('then-ran'), createdAt: at('2026-12-01T09:00:00Z') },
        ),
        session(
          [
            event('2026-12-01T09:00:00Z', 'session.requested'),
            observed('2026-12-01T09:00:20Z', 'working'),
            event('2026-12-01T10:00:00Z', 'session.failed'),
            event('2026-12-01T10:05:00Z', 'session.retry_requested'),
            event('2026-12-01T10:05:01Z', 'session.started'),
            event('2026-12-01T10:05:30Z', 'session.failed'),
          ],
          { sessionId: testId('ran-then-not'), createdAt: at('2026-12-01T09:00:00Z') },
        ),
      ],
      utc,
    );
    expect(report.rows.map((row) => [row.sessionId, row.failedStarts])).toEqual([
      ['then-ran', 1],
      ['ran-then-not', 1],
    ]);
  });

  it('counts each pull request a session began following in the range once', () => {
    const report = sessionActivityReport(
      [
        session([
          event('2026-11-30T09:00:00Z', 'pull.watched', '1#7'),
          event('2026-12-01T09:00:00Z', 'pull.watched', '1#8'),
          event('2026-12-01T10:00:00Z', 'pull.watched', '1#8'),
        ]),
      ],
      utc,
    );
    expect(report.rows[0]?.pulls).toEqual(['1#8']);
  });

  it('names the hour whose waits took longest, once it has enough answers', () => {
    // One session a wait, so no two waits overlap in one log.
    const waits = (hour: string, minutes: number[]) =>
      minutes.map((wait, i) => {
        const begin = at(`2026-12-01T${hour}:00:00Z`);
        return session(
          [
            { kind: 'agent.observed', at: begin, state: 'blocked', pull: null },
            {
              kind: 'agent.observed',
              at: begin + Duration.minutes(wait).toMilliseconds(),
              state: 'working',
              pull: null,
            },
          ],
          { sessionId: testId(`${hour}-${i}`) },
        );
      });
    const report = sessionActivityReport(
      [...waits('09', [1, 2, 3]), ...waits('15', [10, 20, 30]), ...waits('18', [99])],
      utc,
    );
    expect(report.slowestHour).toEqual({ hour: 15, medianSeconds: 1200, answers: 3 });
  });
});

describe('quantile', () => {
  it('reads the median of an even count as the mean of its middle two, and p75 between neighbours', () => {
    expect(quantile([4, 1, 3, 2], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4, 5], 0.75)).toBe(4);
    expect(quantile([], 0.5)).toBeNull();
  });
});
