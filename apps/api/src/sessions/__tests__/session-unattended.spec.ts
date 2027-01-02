import { Duration, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import {
  sessionIdleCheckAt,
  sessionUnattended,
} from '../domain/activity/session-unattended.policy';
import { SessionIdleCheckScheduledDomainEvent } from '../domain/events/session-idle-check-scheduled.domain-event';
import {
  foldSessionLog,
  SESSION_EVENT_KINDS,
  type SessionFold,
  type SessionLogEntry,
} from '../domain/session-state.policy';
import { WorkSessionEntity } from '../domain/work-session.entity';
import { WorkSessionResponseMapper } from '../dtos/work-session-response.mapper';

const NOW = new Date('2026-12-03T18:00:00.000Z');
/** The deployment default (`SESSION_UNATTENDED_AFTER_MINUTES`). */
const AFTER = 10;
const minutesAgo = (minutes: number) =>
  Time.fromDate(NOW).subtract(Duration.minutes(minutes)).toDate();

function logOf(items: Array<[kind: string, payload: unknown, at: Date]>): SessionLogEntry[] {
  return items.map(([kind, payload, occurredAt], index) => ({
    seq: index + 1,
    kind,
    payload,
    occurredAt,
  }));
}

function foldLive(...tail: Array<[kind: string, payload: unknown, at: Date]>): SessionFold {
  return foldSessionLog(
    logOf([
      [SESSION_EVENT_KINDS.REQUESTED, {}, minutesAgo(120)],
      [SESSION_EVENT_KINDS.STARTED, {}, minutesAgo(119)],
      ...tail,
    ]),
  );
}

describe('sessionUnattended: the backend idle policy, at the default 10 minutes', () => {
  it('marks any live open session unattended after 10 minutes even with no recorded turn end (Antigravity, Shell, adopted cloud)', () => {
    const startedAt = minutesAgo(11);
    const fold = foldSessionLog(
      logOf([
        [SESSION_EVENT_KINDS.REQUESTED, {}, minutesAgo(12)],
        [SESSION_EVENT_KINDS.STARTED, {}, startedAt],
        [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'unknown' }, minutesAgo(10)],
      ]),
    );
    expect(sessionUnattended(testId('s1'), fold, AFTER, NOW)).toEqual({
      key: 'unattended:s1:act:2',
      since: startedAt,
      afterMinutes: AFTER,
    });
  });

  // Regression: a threshold hardcoded in the policy ignores SESSION_UNATTENDED_AFTER_MINUTES.
  it('times from the configured threshold, not a fixed one', () => {
    const fold = foldSessionLog(
      logOf([
        [SESSION_EVENT_KINDS.REQUESTED, {}, minutesAgo(12)],
        [SESSION_EVENT_KINDS.STARTED, {}, minutesAgo(11)],
      ]),
    );
    expect(sessionUnattended(testId('s1'), fold, 30, NOW)).toBeNull();
    expect(sessionIdleCheckAt(fold, 30)?.at).toEqual(
      Time.fromDate(minutesAgo(11)).add(Duration.minutes(30)).toDate(),
    );
    expect(sessionUnattended(testId('s1'), fold, 5, NOW)?.afterMinutes).toBe(5);
  });

  it('stays quiet before 10 minutes have elapsed', () => {
    const fold = foldSessionLog(
      logOf([
        [SESSION_EVENT_KINDS.REQUESTED, {}, minutesAgo(10)],
        [SESSION_EVENT_KINDS.STARTED, {}, minutesAgo(9)],
      ]),
    );
    expect(sessionUnattended(testId('s1'), fold, AFTER, NOW)).toBeNull();
  });

  it('preserves the turn:<seq> key when a turn end was the last activity, across done->idle and reading', () => {
    const fold = foldLive(
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }, minutesAgo(45)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'done' }, minutesAgo(35)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'idle' }, minutesAgo(34)],
      [SESSION_EVENT_KINDS.REPORT_ACKNOWLEDGED, { hash: 'turn:4' }, minutesAgo(10)],
      [SESSION_EVENT_KINDS.NAMED, { name: 'Renamed', source: 'user' }, minutesAgo(5)],
    );
    expect(sessionUnattended(testId('s1'), fold, AFTER, NOW)).toEqual({
      key: 'unattended:s1:turn:4',
      since: minutesAgo(35),
      afterMinutes: AFTER,
    });
  });

  // Regression: a turn that flickered working -> unknown -> idle dropped its
  // turn-end time before, leaving the session unreminded (or stuck on an old Done key).
  it('times from leaving work even when the agent flickers through unknown before settling idle', () => {
    const fold = foldLive(
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }, minutesAgo(50)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'unknown' }, minutesAgo(32)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'idle' }, minutesAgo(31)],
    );
    expect(sessionUnattended(testId('s1'), fold, AFTER, NOW)).toEqual({
      key: 'unattended:s1:act:4',
      since: minutesAgo(32),
      afterMinutes: AFTER,
    });
  });

  // Regression: an idle session flickering to unknown and back must not reset the idle clock.
  it('does not reset the clock when an already-idle session flickers through unknown', () => {
    const fold = foldLive(
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }, minutesAgo(45)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'idle' }, minutesAgo(35)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'unknown' }, minutesAgo(10)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'idle' }, minutesAgo(9)],
    );
    expect(sessionUnattended(testId('s1'), fold, AFTER, NOW)).toEqual({
      key: 'unattended:s1:turn:4',
      since: minutesAgo(35),
      afterMinutes: AFTER,
    });
  });

  it('resets the idle clock and mints a new key when the person interacts with the session', () => {
    const before = foldLive([
      SESSION_EVENT_KINDS.AGENT_OBSERVED,
      { state: 'unknown' },
      minutesAgo(90),
    ]);
    expect(sessionUnattended(testId('s1'), before, AFTER, NOW)).toEqual({
      key: 'unattended:s1:act:2',
      since: minutesAgo(119),
      afterMinutes: AFTER,
    });

    const interacted = foldLive(
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'unknown' }, minutesAgo(90)],
      [SESSION_EVENT_KINDS.INTERACTED, { source: 'terminal' }, minutesAgo(5)],
    );
    expect(sessionUnattended(testId('s1'), interacted, AFTER, NOW)).toBeNull();

    const later = Time.fromDate(NOW).add(Duration.minutes(6)).toDate();
    expect(sessionUnattended(testId('s1'), interacted, AFTER, later)).toEqual({
      key: 'unattended:s1:act:4',
      since: minutesAgo(5),
      afterMinutes: AFTER,
    });
  });

  // The owner's rule (2026-12-03): every open session is moving or should be
  // closed, so only a working agent, a close under way and a closed session
  // are left out. Regression: blocked and stopped sessions were skipped, and
  // one blocked for 8 h whose "waiting on you" item was marked Done was told
  // about nowhere.
  it('leaves out only a working agent, a session being closed and a closed one', () => {
    const excluded = [
      foldLive([SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }, minutesAgo(60)]),
      foldLive([
        SESSION_EVENT_KINDS.CLOSE_REQUESTED,
        { acceptUnpushedWork: false },
        minutesAgo(60),
      ]),
      foldLive([SESSION_EVENT_KINDS.CLOSED, {}, minutesAgo(60)]),
    ];
    for (const fold of excluded) {
      expect(sessionUnattended(testId('s1'), fold, AFTER, NOW)).toBeNull();
      expect(sessionIdleCheckAt(fold, AFTER)).toBeNull();
    }
  });

  it('reminds a blocked session from when it became blocked, however long it has waited', () => {
    const fold = foldLive(
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }, minutesAgo(100)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'blocked' }, minutesAgo(90)],
      // The runner's second report confirms the block: the clock does not move.
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'blocked' }, minutesAgo(89)],
    );
    expect(sessionUnattended(testId('s1'), fold, AFTER, NOW)).toEqual({
      key: 'unattended:s1:act:4',
      since: minutesAgo(90),
      afterMinutes: AFTER,
    });
  });

  it('reminds a stopped session from when it stopped, and a repeated stop does not reset it', () => {
    const fold = foldLive(
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }, minutesAgo(100)],
      [SESSION_EVENT_KINDS.STOPPED, {}, minutesAgo(60)],
      [SESSION_EVENT_KINDS.STOPPED, {}, minutesAgo(30)],
    );
    // The stale `working` from before the stop says nothing about a process that ended.
    expect(sessionUnattended(testId('s1'), fold, AFTER, NOW)).toEqual({
      key: 'unattended:s1:act:4',
      since: minutesAgo(60),
      afterMinutes: AFTER,
    });
    const justStopped = foldLive([SESSION_EVENT_KINDS.STOPPED, {}, minutesAgo(3)]);
    expect(sessionUnattended(testId('s1'), justStopped, AFTER, NOW)).toBeNull();
    expect(sessionIdleCheckAt(justStopped, AFTER)).toEqual({
      at: Time.fromDate(minutesAgo(3)).add(Duration.minutes(AFTER)).toDate(),
      activitySeq: 3,
    });
  });

  it('reminds a failed session from its failure', () => {
    const fold = foldLive([SESSION_EVENT_KINDS.FAILED, {}, minutesAgo(60)]);
    expect(sessionUnattended(testId('s1'), fold, AFTER, NOW)).toEqual({
      key: 'unattended:s1:act:3',
      since: minutesAgo(60),
      afterMinutes: AFTER,
    });
  });

  it('reminds a launch that never became ready, from its request', () => {
    const fold = foldSessionLog(logOf([[SESSION_EVENT_KINDS.REQUESTED, {}, minutesAgo(30)]]));
    expect(sessionUnattended(testId('s1'), fold, AFTER, NOW)).toEqual({
      key: 'unattended:s1:act:1',
      since: minutesAgo(30),
      afterMinutes: AFTER,
    });
  });

  it('reminds a session refused a close again, at the quiet period it was in', () => {
    const fold = foldLive(
      [SESSION_EVENT_KINDS.CLOSE_REQUESTED, { acceptUnpushedWork: false }, minutesAgo(60)],
      [
        SESSION_EVENT_KINDS.COMMAND_FAILED,
        { command: 'session.close', code: 'UNPUSHED_WORK' },
        minutesAgo(59),
      ],
    );
    expect(sessionUnattended(testId('s1'), fold, AFTER, NOW)?.key).toBe('unattended:s1:act:2');
  });

  it('restarts the clock when a stopped session is restarted', () => {
    const fold = foldLive(
      [SESSION_EVENT_KINDS.STOPPED, {}, minutesAgo(90)],
      [SESSION_EVENT_KINDS.RESTARTED, {}, minutesAgo(5)],
    );
    expect(sessionUnattended(testId('s1'), fold, AFTER, NOW)).toBeNull();
    expect(sessionIdleCheckAt(fold, AFTER)).toEqual({
      at: Time.fromDate(minutesAgo(5)).add(Duration.minutes(AFTER)).toDate(),
      activitySeq: 4,
    });
  });
});

describe('WorkSessionEntity idle check scheduling', () => {
  const newSession = () =>
    WorkSessionEntity.request({
      organizationId: testId('org-1'),
      projectId: testId('proj-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'calm-otter-1a2b3c',
      agent: 'antigravity',
    });

  it('emits one SessionIdleCheckScheduledDomainEvent per committed idle period, and none on metadata writes', () => {
    const session = newSession();
    session.clearEvents();

    session.recordEvents(
      logOf([
        [SESSION_EVENT_KINDS.REQUESTED, {}, minutesAgo(40)],
        [SESSION_EVENT_KINDS.STARTED, {}, minutesAgo(39)],
      ]),
    );
    const scheduled = session.domainEvents.filter(
      (event) => event instanceof SessionIdleCheckScheduledDomainEvent,
    );
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]).toMatchObject({
      aggregateId: session.id,
      activitySeq: 2,
      quietSince: minutesAgo(39).toISOString(),
      // Regression: the compatibility dueAt was quietSince, and a previous-release worker
      // read the 30-minute gap as clock skew and pushed the reminder to about an hour.
      dueAt: minutesAgo(9).toISOString(),
    });

    // Metadata writes must not schedule duplicate idle checks.
    session.clearEvents();
    session.recordEvents([
      {
        seq: 3,
        kind: SESSION_EVENT_KINDS.NAMED,
        payload: { name: 'My session', source: 'user' },
        occurredAt: minutesAgo(20),
      },
    ]);
    expect(
      session.domainEvents.some((event) => event instanceof SessionIdleCheckScheduledDomainEvent),
    ).toBe(false);

    // An interaction advances the quiet period and schedules a fresh check.
    session.clearEvents();
    session.recordEvents([
      {
        seq: 4,
        kind: SESSION_EVENT_KINDS.INTERACTED,
        payload: { source: 'terminal' },
        occurredAt: minutesAgo(5),
      },
    ]);
    const rescheduled = session.domainEvents.filter(
      (event) => event instanceof SessionIdleCheckScheduledDomainEvent,
    );
    expect(rescheduled).toHaveLength(1);
    expect(rescheduled[0]).toMatchObject({
      activitySeq: 4,
      quietSince: minutesAgo(5).toISOString(),
    });
  });

  it('schedules nothing when a batch leaves the session working', () => {
    const session = newSession();
    session.clearEvents();
    session.recordEvents(
      logOf([
        [SESSION_EVENT_KINDS.REQUESTED, {}, minutesAgo(10)],
        [SESSION_EVENT_KINDS.STARTED, {}, minutesAgo(9)],
        [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }, minutesAgo(8)],
      ]),
    );
    expect(
      session.domainEvents.some((event) => event instanceof SessionIdleCheckScheduledDomainEvent),
    ).toBe(false);
  });
});

// Regression: the mute lived in one browser's localStorage, so another device,
// the extension and the CLI still listed a session the person had muted.
describe('a muted session in its reader’s response', () => {
  const quietBlocked = () => {
    const session = WorkSessionEntity.request({
      organizationId: testId('org-1'),
      projectId: testId('proj-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'calm-otter-1a2b3c',
      agent: 'claude-code',
    });
    session.recordEvents(
      logOf([
        [SESSION_EVENT_KINDS.REQUESTED, {}, minutesAgo(500)],
        [SESSION_EVENT_KINDS.STARTED, {}, minutesAgo(499)],
        [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'blocked' }, minutesAgo(480)],
      ]),
    );
    return session;
  };

  it('is never unattended for the person who muted it, and says it is muted', () => {
    const mapper = new WorkSessionResponseMapper();
    const muted = mapper.toResponse(quietBlocked(), {
      unattendedAfterMinutes: AFTER,
      muted: true,
      now: NOW,
    });
    expect(muted).toMatchObject({ muted: true, unattended: null });
    const theirs = mapper.toResponse(quietBlocked(), {
      unattendedAfterMinutes: AFTER,
      muted: false,
      now: NOW,
    });
    expect(theirs.muted).toBe(false);
    expect(theirs.unattended?.key).toBe('unattended:' + theirs.id + ':act:3');
  });
});
