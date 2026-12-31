import { Duration, systemClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import type { SessionInteractionPort } from '../application/activity/session-interaction.port';
import {
  CLOUD_ACTIVITY_WINDOW,
  SessionInteractionResolver,
  TERMINAL_INTERACTION_WINDOW,
  TERMINAL_SUBMIT_WINDOW,
} from '../application/activity/session-interaction.resolver';
import { SessionCloudActivityDomainEventHandler } from '../application/event-handlers/session-cloud-activity.domain-event-handler';
import { SessionIdleCheckScheduledDomainEventHandler } from '../application/event-handlers/session-idle-check-scheduled.domain-event-handler';
import { CheckSessionIdleCommand } from '../commands/check-session-idle/check-session-idle.command';
import { CheckSessionIdleCommandHandler } from '../commands/check-session-idle/check-session-idle.command-handler';
import { SessionCloudActivityDomainEvent } from '../domain/events/session-cloud-activity.domain-event';
import { SessionIdleCheckScheduledDomainEvent } from '../domain/events/session-idle-check-scheduled.domain-event';
import { SessionUnattendedDomainEvent } from '../domain/events/session-unattended.domain-event';
import { SESSION_EVENT_KINDS } from '../domain/session-state.policy';
import { WorkSessionEntity } from '../domain/work-session.entity';
import { workSessionRepositoryFake } from './session-repository.spec-support';
import { sessionIdleChecksFake } from './sessions-ports.spec-support';

function liveSession(minutesQuiet: number, extra: Array<[string, unknown, Date]> = []) {
  const now = Time.now();
  const at = (mins: number) => now.subtract(Duration.minutes(mins)).toDate();
  const session = WorkSessionEntity.request({
    organizationId: testId('org-1'),
    projectId: testId('proj-1'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'quiet-otter-1a2b3c',
    agent: 'antigravity',
  });
  session.recordEvents([
    { seq: 1, kind: SESSION_EVENT_KINDS.REQUESTED, payload: {}, occurredAt: at(minutesQuiet + 1) },
    { seq: 2, kind: SESSION_EVENT_KINDS.STARTED, payload: {}, occurredAt: at(minutesQuiet) },
    ...extra.map(([kind, payload, occurredAt], i) => ({
      seq: 3 + i,
      kind,
      payload,
      occurredAt,
    })),
  ]);
  session.clearEvents();
  return session;
}

/** When `session` has been quiet for `minutes`. */
function quietFor(session: WorkSessionEntity, minutes: number): Time {
  return Time.fromDate(session.lastActivityAt ?? new Date(0)).add(Duration.minutes(minutes));
}

/** The deployment default (`SESSION_UNATTENDED_AFTER_MINUTES`). */
const AFTER = 10;

afterEach(() => {
  vi.useRealTimers();
});

describe('CheckSessionIdleCommandHandler', () => {
  async function runCheck(
    session: WorkSessionEntity | null,
    activitySeq = 2,
    afterMinutes = AFTER,
  ) {
    const sessions = workSessionRepositoryFake({
      findOneByIdForMachine: async () => (session ? Some(session) : None),
    });
    const idleChecks = sessionIdleChecksFake({
      schedule: async () => undefined,
      announce: async () => undefined,
    });
    const handler = new CheckSessionIdleCommandHandler(
      sessions,
      idleChecks,
      afterMinutes,
      systemClock,
    );
    const fired = await handler.execute(
      new CheckSessionIdleCommand({
        sessionId: session?.id ?? testId('none'),
        organizationId: session?.organizationId ?? testId('org-1'),
        activitySeq,
      }),
    );
    return { fired, idleChecks };
  }

  it('announces SessionUnattendedDomainEvent when the session is still quiet at the scheduled epoch', async () => {
    const session = liveSession(11);
    const { fired, idleChecks } = await runCheck(session);

    expect(fired).toBe(true);
    expect(idleChecks.schedule).not.toHaveBeenCalled();
    expect(idleChecks.announce).toHaveBeenCalledTimes(1);
    const [payload] = idleChecks.announce.mock.calls[0];
    expect(payload).toBeInstanceOf(SessionUnattendedDomainEvent);
    expect(payload).toMatchObject({
      aggregateId: session.id,
      organizationId: session.organizationId,
      key: `unattended:${session.id}:act:2`,
    });
  });

  it('drops stale checks whose activity epoch has already advanced', async () => {
    const session = liveSession(40, [
      [
        SESSION_EVENT_KINDS.INTERACTED,
        { source: 'terminal' },
        Time.now().subtract(Duration.minutes(5)).toDate(),
      ],
    ]);
    const { fired, idleChecks } = await runCheck(session);

    expect(fired).toBe(false);
    expect(idleChecks.schedule).not.toHaveBeenCalled();
    expect(idleChecks.announce).not.toHaveBeenCalled();
  });

  // Regression: when Postgres's clock leads the worker's clock by even a few ms,
  // the outbox claims the job early; rescheduling past the skew prevents losing the alert.
  it('reschedules past clock skew when the job runs before the worker clock reaches 10 minutes', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T18:00:00.000Z'));
    const session = liveSession(9.95);
    const { fired, idleChecks } = await runCheck(session);

    expect(fired).toBe(false);
    expect(idleChecks.announce).not.toHaveBeenCalled();
    expect(idleChecks.schedule).toHaveBeenCalledTimes(1);
    const [check, retryAt] = idleChecks.schedule.mock.calls[0];
    expect(check).toEqual({
      sessionId: session.id,
      organizationId: session.organizationId,
      activitySeq: 2,
    });
    expect(retryAt.getTime()).toBeGreaterThan(quietFor(session, AFTER).toEpochMilliseconds());
  });

  // Regression: a check staged under a lower threshold was treated as clock skew,
  // and the gap added again pushed the reminder far past the new threshold.
  it('reschedules a check staged under a lower threshold for the current due time, not past it', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T18:00:00.000Z'));
    const session = liveSession(11);
    const { fired, idleChecks } = await runCheck(session, 2, 30);

    expect(fired).toBe(false);
    expect(idleChecks.announce).not.toHaveBeenCalled();
    const [, retryAt] = idleChecks.schedule.mock.calls[0];
    const late = Time.fromDate(retryAt).since(quietFor(session, 30)).toSeconds();
    expect(late).toBeGreaterThan(0);
    expect(late).toBeLessThanOrEqual(2);
  });

  it('drops checks without rescheduling when the session is missing or stopped', async () => {
    const missing = await runCheck(null);
    expect(missing.fired).toBe(false);
    expect(missing.idleChecks.schedule).not.toHaveBeenCalled();
    expect(missing.idleChecks.announce).not.toHaveBeenCalled();

    const stopped = await runCheck(
      liveSession(45, [[SESSION_EVENT_KINDS.STOPPED, {}, new Date()]]),
    );
    expect(stopped.fired).toBe(false);
    expect(stopped.idleChecks.schedule).not.toHaveBeenCalled();
    expect(stopped.idleChecks.announce).not.toHaveBeenCalled();
  });
});

describe('SessionCloudActivityDomainEventHandler', () => {
  it('forwards outbox-staged cloud chat activity to SessionInteractionPort', async () => {
    const interaction: SessionInteractionPort = {
      recordTerminalInput: vi.fn(),
      recordCloudActivity: vi.fn().mockResolvedValue(undefined),
    };
    const handler = new SessionCloudActivityDomainEventHandler(interaction);
    await handler.handle(
      new SessionCloudActivityDomainEvent({
        aggregateId: testId('s1'),
        organizationId: testId('org-1'),
        source: 'cloud-reply',
        activityId: 'reply-1',
        reason: 'queued cloud reply',
      }),
    );
    expect(interaction.recordCloudActivity).toHaveBeenCalledWith('s1', 'cloud-reply', 'reply-1');
  });
});

describe('SessionIdleCheckScheduledDomainEventHandler', () => {
  it('schedules the check for the start of the quiet period plus the configured threshold', async () => {
    const checks = sessionIdleChecksFake({ schedule: async () => undefined });
    const handler = new SessionIdleCheckScheduledDomainEventHandler(checks, 25);
    const quietSince = new Date('2026-12-03T18:00:00.000Z');
    const event = new SessionIdleCheckScheduledDomainEvent({
      aggregateId: testId('s1'),
      organizationId: testId('org-1'),
      activitySeq: 4,
      quietSince: quietSince.toISOString(),
      reason: 'quiet',
    });
    await handler.handle(event);
    expect(checks.schedule).toHaveBeenCalledWith(
      { sessionId: 's1', organizationId: 'org-1', activitySeq: 4 },
      new Date('2026-12-03T18:25:00.000Z'),
      event.metadata.correlationId,
    );
  });

  // Regression: an outbox row staged before the deploy has only `dueAt`; reading it as
  // `quietSince` gave NaN and dropped the check, so the reminder was never pushed.
  it('still schedules an event staged before quietSince existed, at its dueAt', async () => {
    const checks = sessionIdleChecksFake({ schedule: async () => undefined });
    const handler = new SessionIdleCheckScheduledDomainEventHandler(checks, 10);
    await handler.handle({
      aggregateId: testId('s1'),
      organizationId: testId('org-1'),
      activitySeq: 4,
      dueAt: '2026-12-03T18:30:00.000Z',
      metadata: { correlationId: 'c1', timestamp: Date.parse('2026-12-03T18:00:00.000Z') },
    });
    expect(checks.schedule).toHaveBeenCalledWith(
      { sessionId: 's1', organizationId: 'org-1', activitySeq: 4 },
      new Date('2026-12-03T18:30:00.000Z'),
      'c1',
    );
  });
});

describe('SessionInteractionResolver', () => {
  const APPENDED = { accepted: [], rejected: [], appended: [] };

  function setupResolver(minutesQuiet: number) {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T18:00:00.000Z'));
    const session = liveSession(minutesQuiet);
    const sessions = workSessionRepositoryFake({
      findOneByIdForMachine: async () => Some(session),
      appendEventsIf: async () => APPENDED,
    });
    return {
      session,
      appendEventsIf: sessions.appendEventsIf,
      resolver: new SessionInteractionResolver(sessions, systemClock),
    };
  }

  it('throttles continuous typing to once per minute, and allows prompt submission after 5 seconds', async () => {
    const { session, appendEventsIf, resolver } = setupResolver(35);

    await resolver.recordTerminalInput(session.id, false);
    await resolver.recordTerminalInput(session.id, false);
    expect(appendEventsIf).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(TERMINAL_SUBMIT_WINDOW.toMilliseconds());
    await resolver.recordTerminalInput(session.id, true);
    expect(appendEventsIf).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(TERMINAL_INTERACTION_WINDOW.minus(Duration.seconds(1)).toMilliseconds());
    await resolver.recordTerminalInput(session.id, false);
    expect(appendEventsIf).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(1_000);
    await resolver.recordTerminalInput(session.id, false);
    expect(appendEventsIf).toHaveBeenCalledTimes(3);
  });

  // Regression: a transient DB failure on an outbox-delivered cloud activity
  // event must not poison the in-memory throttle and drop the 5-second retry.
  it('does not suppress an outbox retry after a transient DB failure in recordCloudActivity', async () => {
    const { session, appendEventsIf, resolver } = setupResolver(35);
    appendEventsIf
      .mockRejectedValueOnce(new Error('connection reset'))
      .mockResolvedValueOnce(APPENDED);

    await expect(resolver.recordCloudActivity(session.id, 'cloud-events', null)).rejects.toThrow(
      'connection reset',
    );
    vi.advanceTimersByTime(5_000);
    await resolver.recordCloudActivity(session.id, 'cloud-events', null);
    expect(appendEventsIf).toHaveBeenCalledTimes(2);
  });

  // Regression: when a plain keystroke hits a 60s DB no-op (lastActivityAt was
  // 12s ago), stamping the real lastActivityAt rather than `now` ensures an
  // Enter submission 1 second later is still recorded.
  it('does not let a throttled plain keystroke mask a submitted Enter press', async () => {
    const { session, appendEventsIf, resolver } = setupResolver(0.2);
    appendEventsIf.mockResolvedValueOnce(null).mockResolvedValueOnce(APPENDED);

    await resolver.recordTerminalInput(session.id, false);
    vi.advanceTimersByTime(1_000);
    await resolver.recordTerminalInput(session.id, true);
    expect(appendEventsIf).toHaveBeenCalledTimes(2);
  });

  it('records each cloud activity that has an id, however close together', async () => {
    const { session, appendEventsIf, resolver } = setupResolver(35);
    await resolver.recordCloudActivity(session.id, 'cloud-events', null);
    await resolver.recordCloudActivity(session.id, 'cloud-events', 'activity-2');
    expect(appendEventsIf).toHaveBeenCalledTimes(2);
  });

  it('counts a cloud activity the row was too fresh for from the row’s last one', async () => {
    const { session, appendEventsIf, resolver } = setupResolver(0.2);
    appendEventsIf.mockResolvedValueOnce(null);
    await resolver.recordCloudActivity(session.id, 'cloud-events', null);

    const window = CLOUD_ACTIVITY_WINDOW.minus(Duration.minutes(0.2));
    vi.advanceTimersByTime(window.minus(Duration.milliseconds(1)).toMilliseconds());
    await resolver.recordCloudActivity(session.id, 'cloud-events', null);
    expect(appendEventsIf).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    await resolver.recordCloudActivity(session.id, 'cloud-events', null);
    expect(appendEventsIf).toHaveBeenCalledTimes(2);
  });

  it('appends under the lock only to a live row whose last activity is a whole window old', async () => {
    const { session, appendEventsIf, resolver } = setupResolver(35);
    await resolver.recordTerminalInput(session.id, false);
    const holds = appendEventsIf.mock.calls[0]?.[2];
    const now = Time.now();
    const last = (ago: Duration) => ({
      ...session.fold,
      lastActivityAt: now.subtract(ago).toDate(),
    });
    const short = TERMINAL_INTERACTION_WINDOW.minus(Duration.milliseconds(1));
    expect(holds?.(last(TERMINAL_INTERACTION_WINDOW), null)).toBe(true);
    expect(holds?.(last(short), null)).toBe(false);
    expect(holds?.({ ...session.fold, lastActivityAt: null }, null)).toBe(true);
    expect(holds?.({ ...session.fold, stoppedAt: now.toDate() }, null)).toBe(false);
  });
});
