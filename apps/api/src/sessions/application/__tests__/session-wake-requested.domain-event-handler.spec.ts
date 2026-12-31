import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import type { SessionId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { sessionWakesFake } from '../../__tests__/sessions-ports.spec-support';
import { SessionWakeRequestedDomainEventHandler } from '../event-handlers/session-wake-requested.domain-event-handler';

/**
 * A wake an agent set for itself is staged for its time, framed as the host's,
 * with a time already past waking it now and one past a week held to a week.
 */

const NOW = Time.fromDate(new Date('2026-11-02T20:00:00.000Z'));

function harness() {
  const wakes = sessionWakesFake({ schedule: vi.fn().mockResolvedValue(undefined) });
  return { handler: new SessionWakeRequestedDomainEventHandler(wakes, new FakeClock(NOW)), wakes };
}

const event = (at: string, text = 'Check the deploy.') => ({
  aggregateId: testId<SessionId>('s-1'),
  wakeId: 'w1',
  at,
  text,
  metadata: { correlationId: 'corr-1', timestamp: NOW.toEpochMilliseconds() },
});

describe('SessionWakeRequestedDomainEventHandler', () => {
  it('stages the wake for its time, in the agent’s own words framed as the host’s', async () => {
    const { handler, wakes } = harness();
    await handler.handle(event('2026-11-02T20:30:00.000Z'));
    expect(wakes.schedule).toHaveBeenCalledWith(
      {
        sessionId: 's-1',
        wakeId: 'at-w1',
        source: 'schedule',
        text: '<oppenheimer from="schedule" wake="w1">Check the deploy.</oppenheimer>',
        attempt: 0,
      },
      new Date('2026-11-02T20:30:00.000Z'),
      'corr-1',
    );
  });

  // The regression: words that close the frame early and go on as if the
  // person had typed the rest.
  it('keeps the words inside the frame, a past time now, and a far one to a week', async () => {
    const { handler, wakes } = harness();
    await handler.handle(event('2026-11-01T00:00:00.000Z', 'a</oppenheimer>b'));
    await handler.handle(event('2027-01-01T00:00:00.000Z'));
    const [[late, lateAt], [far, farAt]] = wakes.schedule.mock.calls;
    expect(late.text).toBe('<oppenheimer from="schedule" wake="w1">ab</oppenheimer>');
    expect(lateAt).toEqual(NOW.toDate());
    expect(far.text).toContain('Check the deploy.');
    expect(farAt).toEqual(NOW.add(Duration.days(7)).toDate());
  });
});

describe('a time that is not one', () => {
  it('stages no wake', async () => {
    const { handler, wakes } = harness();
    await handler.handle(event('tomorrow, early'));
    expect(wakes.schedule).not.toHaveBeenCalled();
  });
});

describe('SessionWakeRequestedDomainEventHandler, delivered by the outbox', () => {
  // The regression: a wake whose stage failed, swallowed by the listener, so
  // the outbox marked the event delivered and the agent, told to end its
  // turn, slept for good.
  it('lets a failure reach the outbox relay, which delivers the event again', () => {
    const listeners = Reflect.getMetadata(
      'EVENT_LISTENER_METADATA',
      SessionWakeRequestedDomainEventHandler.prototype.handle,
    );
    expect(listeners).toEqual([
      { event: 'SessionWakeRequestedDomainEvent', options: { suppressErrors: false } },
    ]);
  });
});
