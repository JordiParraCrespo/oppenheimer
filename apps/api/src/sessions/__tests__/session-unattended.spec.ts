import { SESSION_UNATTENDED_AFTER_MS } from '@oppenheimer/shared/sessions';
import { describe, expect, it } from 'vitest';
import { SessionIdleCheckScheduledDomainEvent } from '../domain/events/session-idle-check-scheduled.domain-event';
import {
  foldSessionLog,
  SESSION_EVENT_KINDS,
  type SessionFold,
  type SessionLogEntry,
} from '../domain/session-state.policy';
import { sessionIdleCheckAt, sessionUnattended } from '../domain/session-unattended.policy';
import { WorkSessionEntity } from '../domain/work-session.entity';

const NOW = new Date('2026-12-03T18:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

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

describe('sessionUnattended: backend 30-minute idle policy', () => {
  it('marks any live open session unattended after 30 minutes even with no recorded turn end (Antigravity, Shell, adopted cloud)', () => {
    const startedAt = minutesAgo(31);
    const fold = foldSessionLog(
      logOf([
        [SESSION_EVENT_KINDS.REQUESTED, {}, minutesAgo(32)],
        [SESSION_EVENT_KINDS.STARTED, {}, startedAt],
        [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'unknown' }, minutesAgo(30)],
      ]),
    );
    expect(sessionUnattended('s1', fold, NOW)).toEqual({
      key: 'unattended:s1:act:2',
      since: startedAt,
    });
  });

  it('stays quiet before 30 minutes have elapsed', () => {
    const fold = foldSessionLog(
      logOf([
        [SESSION_EVENT_KINDS.REQUESTED, {}, minutesAgo(30)],
        [SESSION_EVENT_KINDS.STARTED, {}, minutesAgo(29)],
      ]),
    );
    expect(sessionUnattended('s1', fold, NOW)).toBeNull();
  });

  it('preserves the turn:<seq> key when a turn end was the last activity, across done->idle and reading', () => {
    const fold = foldLive(
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }, minutesAgo(45)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'done' }, minutesAgo(35)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'idle' }, minutesAgo(34)],
      [SESSION_EVENT_KINDS.REPORT_ACKNOWLEDGED, { hash: 'turn:4' }, minutesAgo(10)],
      [SESSION_EVENT_KINDS.NAMED, { name: 'Renamed', source: 'user' }, minutesAgo(5)],
    );
    expect(sessionUnattended('s1', fold, NOW)).toEqual({
      key: 'unattended:s1:turn:4',
      since: minutesAgo(35),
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
    expect(sessionUnattended('s1', fold, NOW)).toEqual({
      key: 'unattended:s1:act:4',
      since: minutesAgo(32),
    });
  });

  // Regression: an idle session flickering to unknown and back must not reset the 30-minute clock.
  it('does not reset the clock when an already-idle session flickers through unknown', () => {
    const fold = foldLive(
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }, minutesAgo(45)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'idle' }, minutesAgo(35)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'unknown' }, minutesAgo(10)],
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'idle' }, minutesAgo(9)],
    );
    expect(sessionUnattended('s1', fold, NOW)).toEqual({
      key: 'unattended:s1:turn:4',
      since: minutesAgo(35),
    });
  });

  it('resets the 30-minute clock and mints a new key when the person interacts with the session', () => {
    const before = foldLive([
      SESSION_EVENT_KINDS.AGENT_OBSERVED,
      { state: 'unknown' },
      minutesAgo(90),
    ]);
    expect(sessionUnattended('s1', before, NOW)).toEqual({
      key: 'unattended:s1:act:2',
      since: minutesAgo(119),
    });

    const interacted = foldLive(
      [SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'unknown' }, minutesAgo(90)],
      [SESSION_EVENT_KINDS.INTERACTED, { source: 'terminal' }, minutesAgo(10)],
    );
    expect(sessionUnattended('s1', interacted, NOW)).toBeNull();

    const later = new Date(NOW.getTime() + 25 * 60_000);
    expect(sessionUnattended('s1', interacted, later)).toEqual({
      key: 'unattended:s1:act:4',
      since: minutesAgo(10),
    });
  });

  it('excludes stopped, closing, closed, starting, failed, working, and blocked sessions', () => {
    expect(
      sessionUnattended('s1', foldLive([SESSION_EVENT_KINDS.STOPPED, {}, minutesAgo(60)]), NOW),
    ).toBeNull();
    expect(
      sessionUnattended(
        's1',
        foldLive([
          SESSION_EVENT_KINDS.CLOSE_REQUESTED,
          { acceptUnpushedWork: false },
          minutesAgo(1),
        ]),
        NOW,
      ),
    ).toBeNull();
    expect(
      sessionUnattended('s1', foldLive([SESSION_EVENT_KINDS.CLOSED, {}, minutesAgo(60)]), NOW),
    ).toBeNull();
    expect(
      sessionUnattended('s1', foldLive([SESSION_EVENT_KINDS.FAILED, {}, minutesAgo(60)]), NOW),
    ).toBeNull();
    expect(
      sessionUnattended(
        's1',
        foldLive([SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }, minutesAgo(60)]),
        NOW,
      ),
    ).toBeNull();
    expect(
      sessionUnattended(
        's1',
        foldLive([SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'blocked' }, minutesAgo(60)]),
        NOW,
      ),
    ).toBeNull();
  });

  it('restarts the clock when a stopped session is restarted', () => {
    const fold = foldLive(
      [SESSION_EVENT_KINDS.STOPPED, {}, minutesAgo(90)],
      [SESSION_EVENT_KINDS.RESTARTED, {}, minutesAgo(15)],
    );
    expect(sessionUnattended('s1', fold, NOW)).toBeNull();
    expect(sessionIdleCheckAt(fold, NOW)).toEqual({
      at: new Date(minutesAgo(15).getTime() + SESSION_UNATTENDED_AFTER_MS),
      activitySeq: 4,
    });
  });
});

describe('WorkSessionEntity idle check scheduling', () => {
  const newSession = () =>
    WorkSessionEntity.request({
      organizationId: 'org-1',
      projectId: 'proj-1',
      createdByUserId: 'user-1',
      hostId: 'host-1',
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
      dueAt: new Date(minutesAgo(39).getTime() + SESSION_UNATTENDED_AFTER_MS).toISOString(),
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
      dueAt: new Date(minutesAgo(5).getTime() + SESSION_UNATTENDED_AFTER_MS).toISOString(),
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
