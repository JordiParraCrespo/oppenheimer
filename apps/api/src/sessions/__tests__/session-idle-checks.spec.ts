import type { EventEmitter2 } from '@nestjs/event-emitter';
import { SESSION_UNATTENDED_AFTER_MS } from '@oppenheimer/shared/sessions';
import { None, Some } from 'oxide.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionCloudActivityDomainEventHandler } from '../application/event-handlers/session-cloud-activity.domain-event-handler';
import { SessionIdleCheckScheduledDomainEventHandler } from '../application/event-handlers/session-idle-check-scheduled.domain-event-handler';
import type { SessionIdleChecksPort } from '../application/session-idle-checks.port';
import type { SessionInteractionPort } from '../application/session-interaction.port';
import {
  SessionInteractionResolver,
  TERMINAL_INTERACTION_WINDOW_MS,
  TERMINAL_SUBMIT_WINDOW_MS,
} from '../application/session-interaction.resolver';
import { CheckSessionIdleCommand } from '../commands/check-session-idle/check-session-idle.command';
import { CheckSessionIdleCommandHandler } from '../commands/check-session-idle/check-session-idle.command-handler';
import type { WorkSessionRepositoryPort } from '../database/work-session.repository.port';
import { SessionCloudActivityDomainEvent } from '../domain/events/session-cloud-activity.domain-event';
import { SessionIdleCheckScheduledDomainEvent } from '../domain/events/session-idle-check-scheduled.domain-event';
import { SessionUnattendedDomainEvent } from '../domain/events/session-unattended.domain-event';
import { SESSION_EVENT_KINDS } from '../domain/session-state.policy';
import { WorkSessionEntity } from '../domain/work-session.entity';

function liveSession(minutesQuiet: number, extra: Array<[string, unknown, Date]> = []) {
  const now = Date.now();
  const at = (mins: number) => new Date(now - mins * 60_000);
  const session = WorkSessionEntity.request({
    organizationId: 'org-1',
    projectId: 'proj-1',
    createdByUserId: 'user-1',
    hostId: 'host-1',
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

afterEach(() => {
  vi.useRealTimers();
});

describe('CheckSessionIdleCommandHandler', () => {
  const noChecks = (): SessionIdleChecksPort => ({
    schedule: vi.fn().mockResolvedValue(undefined),
  });

  it('emits SessionUnattendedDomainEvent when the session is still quiet at the scheduled epoch', async () => {
    const session = liveSession(31);
    const sessions = {
      findOneByIdForMachine: vi.fn().mockResolvedValue(Some(session)),
    } as unknown as WorkSessionRepositoryPort;
    const events = { emitAsync: vi.fn().mockResolvedValue([]) } as unknown as EventEmitter2;
    const idleChecks = noChecks();

    const handler = new CheckSessionIdleCommandHandler(sessions, idleChecks, events);
    const fired = await handler.execute(
      new CheckSessionIdleCommand({
        sessionId: session.id,
        organizationId: session.organizationId,
        activitySeq: 2,
      }),
    );

    expect(fired).toBe(true);
    expect(idleChecks.schedule).not.toHaveBeenCalled();
    expect(events.emitAsync).toHaveBeenCalledTimes(1);
    const [eventName, payload] = vi.mocked(events.emitAsync).mock.calls[0];
    expect(eventName).toBe(SessionUnattendedDomainEvent.name);
    expect(payload).toBeInstanceOf(SessionUnattendedDomainEvent);
    expect(payload).toMatchObject({
      aggregateId: session.id,
      organizationId: session.organizationId,
      key: `unattended:${session.id}:act:2`,
    });
  });

  it('drops stale checks whose activity epoch has already advanced', async () => {
    const session = liveSession(40, [
      [SESSION_EVENT_KINDS.INTERACTED, { source: 'terminal' }, new Date(Date.now() - 5 * 60_000)],
    ]);
    const sessions = {
      findOneByIdForMachine: vi.fn().mockResolvedValue(Some(session)),
    } as unknown as WorkSessionRepositoryPort;
    const events = { emitAsync: vi.fn().mockResolvedValue([]) } as unknown as EventEmitter2;
    const idleChecks = noChecks();

    const handler = new CheckSessionIdleCommandHandler(sessions, idleChecks, events);
    const fired = await handler.execute(
      new CheckSessionIdleCommand({
        sessionId: session.id,
        organizationId: session.organizationId,
        activitySeq: 2,
      }),
    );

    expect(fired).toBe(false);
    expect(idleChecks.schedule).not.toHaveBeenCalled();
    expect(events.emitAsync).not.toHaveBeenCalled();
  });

  // Regression: when Postgres's clock leads the worker's clock by even a few ms,
  // the outbox claims the job early; rescheduling past the skew prevents losing the alert.
  it('reschedules past clock skew when the job runs before the worker clock reaches 30 minutes', async () => {
    vi.useFakeTimers();
    const now = new Date('2026-12-03T18:00:00.000Z');
    vi.setSystemTime(now);
    const session = liveSession(29.95); // 3 seconds before 30 minutes on worker clock
    const sessions = {
      findOneByIdForMachine: vi.fn().mockResolvedValue(Some(session)),
    } as unknown as WorkSessionRepositoryPort;
    const events = { emitAsync: vi.fn().mockResolvedValue([]) } as unknown as EventEmitter2;
    const idleChecks = noChecks();

    const handler = new CheckSessionIdleCommandHandler(sessions, idleChecks, events);
    const fired = await handler.execute(
      new CheckSessionIdleCommand({
        sessionId: session.id,
        organizationId: session.organizationId,
        activitySeq: 2,
      }),
    );

    expect(fired).toBe(false);
    expect(events.emitAsync).not.toHaveBeenCalled();
    expect(idleChecks.schedule).toHaveBeenCalledTimes(1);
    const [check, retryAt] = vi.mocked(idleChecks.schedule).mock.calls[0];
    expect(check).toEqual({
      sessionId: session.id,
      organizationId: session.organizationId,
      activitySeq: 2,
    });
    expect(retryAt.getTime()).toBeGreaterThan(
      (session.lastActivityAt?.getTime() ?? 0) + SESSION_UNATTENDED_AFTER_MS,
    );
  });

  it('drops checks without rescheduling when the session is missing or stopped', async () => {
    const events = { emitAsync: vi.fn().mockResolvedValue([]) } as unknown as EventEmitter2;
    const idleChecks = noChecks();

    const missing = new CheckSessionIdleCommandHandler(
      {
        findOneByIdForMachine: vi.fn().mockResolvedValue(None),
      } as unknown as WorkSessionRepositoryPort,
      idleChecks,
      events,
    );
    expect(
      await missing.execute(
        new CheckSessionIdleCommand({ sessionId: 'none', organizationId: 'org-1', activitySeq: 2 }),
      ),
    ).toBe(false);

    const stopped = liveSession(45, [[SESSION_EVENT_KINDS.STOPPED, {}, new Date()]]);
    const stoppedHandler = new CheckSessionIdleCommandHandler(
      {
        findOneByIdForMachine: vi.fn().mockResolvedValue(Some(stopped)),
      } as unknown as WorkSessionRepositoryPort,
      idleChecks,
      events,
    );
    expect(
      await stoppedHandler.execute(
        new CheckSessionIdleCommand({
          sessionId: stopped.id,
          organizationId: stopped.organizationId,
          activitySeq: 2,
        }),
      ),
    ).toBe(false);
    expect(idleChecks.schedule).not.toHaveBeenCalled();
    expect(events.emitAsync).not.toHaveBeenCalled();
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
        aggregateId: 's1',
        organizationId: 'org-1',
        source: 'cloud-reply',
        activityId: 'reply-1',
        reason: 'queued cloud reply',
      }),
    );
    expect(interaction.recordCloudActivity).toHaveBeenCalledWith('s1', 'cloud-reply', 'reply-1');
  });
});

describe('SessionIdleCheckScheduledDomainEventHandler', () => {
  it('schedules the delayed check for dueAt', async () => {
    const checks: SessionIdleChecksPort = { schedule: vi.fn().mockResolvedValue(undefined) };
    const handler = new SessionIdleCheckScheduledDomainEventHandler(checks);
    const dueAt = new Date(Date.now() + SESSION_UNATTENDED_AFTER_MS);
    const event = new SessionIdleCheckScheduledDomainEvent({
      aggregateId: 's1',
      organizationId: 'org-1',
      activitySeq: 4,
      dueAt: dueAt.toISOString(),
      reason: 'quiet',
    });
    await handler.handle(event);
    expect(checks.schedule).toHaveBeenCalledWith(
      { sessionId: 's1', organizationId: 'org-1', activitySeq: 4 },
      dueAt,
      event.metadata.correlationId,
    );
  });
});

describe('SessionInteractionResolver', () => {
  it('throttles continuous typing to once per minute, and allows prompt submission after 5 seconds', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T18:00:00.000Z'));

    const session = liveSession(35);
    const appendEventsIf = vi.fn().mockResolvedValue({ accepted: [], rejected: [], appended: [] });
    const sessions = {
      findOneByIdForMachine: vi.fn().mockResolvedValue(Some(session)),
      appendEventsIf,
    } as unknown as WorkSessionRepositoryPort;

    const resolver = new SessionInteractionResolver(sessions);
    await resolver.recordTerminalInput(session.id, false);
    await resolver.recordTerminalInput(session.id, false);
    expect(appendEventsIf).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(TERMINAL_SUBMIT_WINDOW_MS);
    await resolver.recordTerminalInput(session.id, true);
    expect(appendEventsIf).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(TERMINAL_INTERACTION_WINDOW_MS - 1_000);
    await resolver.recordTerminalInput(session.id, false);
    expect(appendEventsIf).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(1_000);
    await resolver.recordTerminalInput(session.id, false);
    expect(appendEventsIf).toHaveBeenCalledTimes(3);
  });

  // Regression: a transient DB failure on an outbox-delivered cloud activity
  // event must not poison the in-memory throttle and drop the 5-second retry.
  it('does not suppress an outbox retry after a transient DB failure in recordCloudActivity', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T18:00:00.000Z'));

    const session = liveSession(35);
    const appendEventsIf = vi
      .fn()
      .mockRejectedValueOnce(new Error('connection reset'))
      .mockResolvedValueOnce({ accepted: [], rejected: [], appended: [] });
    const sessions = {
      findOneByIdForMachine: vi.fn().mockResolvedValue(Some(session)),
      appendEventsIf,
    } as unknown as WorkSessionRepositoryPort;

    const resolver = new SessionInteractionResolver(sessions);
    await expect(resolver.recordCloudActivity(session.id, 'cloud-events', null)).rejects.toThrow(
      'connection reset',
    );

    vi.advanceTimersByTime(5_000);
    await resolver.recordCloudActivity(session.id, 'cloud-events', null);
    expect(appendEventsIf).toHaveBeenCalledTimes(2);
  });

  // Regression: when a plain keystroke hits a 60s DB no-op (lastActivityAt was
  // 10s ago), stamping the real lastActivityAt rather than `now` ensures an
  // Enter submission 1 second later is still recorded.
  it('does not let a throttled plain keystroke mask a submitted Enter press', async () => {
    vi.useFakeTimers();
    const now = new Date('2026-12-03T18:00:00.000Z');
    vi.setSystemTime(now);

    const session = liveSession(0.2); // 12 seconds quiet (< 60s, >= 5s)
    const appendEventsIf = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ accepted: [], rejected: [], appended: [] });
    const sessions = {
      findOneByIdForMachine: vi.fn().mockResolvedValue(Some(session)),
      appendEventsIf,
    } as unknown as WorkSessionRepositoryPort;

    const resolver = new SessionInteractionResolver(sessions);
    await resolver.recordTerminalInput(session.id, false);
    vi.advanceTimersByTime(1_000);
    await resolver.recordTerminalInput(session.id, true);
    expect(appendEventsIf).toHaveBeenCalledTimes(2);
  });
});
