import { setImmediate as settled } from 'node:timers/promises';
import type { Type } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { systemClock } from '@oppenheimer/backend-core';
import type { HostId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionAutomation } from '../automations/__tests__/automation-rows.spec-support';
import { automationRepositoryFake } from '../automations/__tests__/automations-ports.spec-support';
import { HostUnpairedPausesAutomationsDomainEventHandler } from '../automations/application/event-handlers/host-unpaired.domain-event-handler';
import { HostRegisteredDomainEventHandler } from '../hosts/application/event-handlers/host-registered.domain-event-handler';
import { HostRegisteredDomainEvent } from '../hosts/domain/events/host-registered.domain-event';
import { HostUnpairedDomainEvent } from '../hosts/domain/events/host-unpaired.domain-event';
import { linkRegistryFake } from '../links/__tests__/links-ports.spec-support';
import { runnerLinkFake } from '../links/__tests__/runner-link.spec-support';
import { HostUnpairedDomainEventHandler } from '../relay/application/event-handlers/host-unpaired.domain-event-handler';
import {
  sessionBatches,
  workSessionRepositoryFake,
} from '../sessions/__tests__/session-repository.spec-support';
import { storedSession } from '../sessions/__tests__/session-rows.spec-support';
import { HostUnpairedStopsSessionsDomainEventHandler } from '../sessions/application/event-handlers/host-unpaired.domain-event-handler';
import { HostUnpairedClosesSessionsDomainEventHandler } from '../sessions/application/event-handlers/host-unpaired-wipe.domain-event-handler';
import { storedUser } from '../users/__tests__/user-rows.spec-support';
import { userRepositoryFake } from '../users/__tests__/users-ports.spec-support';
import { workspaceEventBusFake } from '../workspace-events/__tests__/workspace-events-ports.spec-support';
import { HostChangesDomainEventHandler } from '../workspace-events/application/event-handlers/host-changes.domain-event-handler';
import { testId } from './ids.spec-support';
import { queueFake } from './store-fakes.spec-support';

/**
 * One outbox row is one delivery to every listener of its event, so a listener that
 * fails makes its siblings run again. These deliver an event through Nest's own
 * emitter, as the relay does, with a failure in the middle, and hold the two halves:
 * the failure reaches the relay (or the lost effect is never repaired), and what the
 * siblings already did is not done twice.
 */
const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');
const down = () => new Error('down for a moment');

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

/** Delivers `event` to the listeners as the relay does: awaited, its fields as plain JSON. */
async function relayTo(...listeners: object[]) {
  const module = await Test.createTestingModule({
    imports: [EventEmitterModule.forRoot()],
    providers: listeners.map((listener) => ({
      provide: listener.constructor as Type,
      useValue: listener,
    })),
  }).compile();
  await module.init();
  close = () => module.close();
  return async (event: object) => {
    const payload = JSON.parse(JSON.stringify(event));
    const outcome = await module
      .get(EventEmitter2)
      .emitAsync(event.constructor.name, payload)
      .then(
        () => 'delivered' as const,
        () => 'owed again' as const,
      );
    // A first rejection answers while the other listeners are still running.
    await settled();
    return outcome;
  };
}

/** Sessions on one host whose log refuses the first entry of `failing`, and keys entries as the table does. */
function sessionsOnHost(failing: string) {
  const all = ['s1', 's2', 's3'].map((id) => storedSession(testId(id), { hostId: HOST }));
  const entries = new Map<string, string>();
  let refusals = 1;
  const open = () => sessionBatches(all.filter(({ id }) => ![...entries.values()].includes(id)));
  const repository = workSessionRepositoryFake({
    findRunningOnHostForSystem: open,
    findUnresolvedOnHostForSystem: open,
    appendEvents: async (session, [event]) => {
      if (session.id === failing && refusals-- > 0) throw down();
      entries.set(`${session.id}:${event.idempotencyKey}`, session.id);
      return { accepted: [], rejected: [], appended: [] };
    },
  });
  return { repository, ended: () => [...entries.values()].sort() };
}

describe('a removed host, delivered again after some of its listeners failed', () => {
  it.each([
    ['stops', false],
    ['closes', true],
  ])('%s every session once and pauses every automation once', async (_what, wipe) => {
    const { repository, ended } = sessionsOnHost('s1');
    const routines = [sessionAutomation({}, testId('a1')), sessionAutomation({}, testId('a2'))];
    const saved: string[] = [];
    let conflicts = 1;
    const automations = automationRepositoryFake({
      // What the row says, not the copy a failed save left changed in memory.
      findLiveOnHostForSystem: async () =>
        routines.map(({ id }) =>
          sessionAutomation(
            saved.includes(id)
              ? { pausedAt: new Date('2026-12-01T00:00:00Z'), pausedReason: 'host_unpaired' }
              : {},
            id,
          ),
        ),
      saveForSystem: async ({ id }) => {
        if (id === 'a1' && conflicts-- > 0) throw down();
        saved.push(id);
      },
    });
    const link = runnerLinkFake({ hostId: HOST, close: vi.fn() });
    let linked = true;
    link.close.mockImplementation(() => {
      linked = false;
    });
    const publish = vi.fn(async () => undefined);
    const deliver = await relayTo(
      new HostUnpairedStopsSessionsDomainEventHandler(repository),
      new HostUnpairedClosesSessionsDomainEventHandler(repository),
      new HostUnpairedPausesAutomationsDomainEventHandler(automations, systemClock),
      new HostUnpairedDomainEventHandler(
        linkRegistryFake({ find: () => (linked ? link : undefined) }),
      ),
      new HostChangesDomainEventHandler(workspaceEventBusFake({ publish })),
    );
    const event = new HostUnpairedDomainEvent({
      aggregateId: HOST,
      ownerUserId: testId('user-1'),
      wipe,
      reason: 'removed',
    });

    expect(await deliver(event)).toBe('owed again');
    // One that failed holds back none of those after it.
    expect(ended()).toEqual(['s2', 's3']);
    expect(saved).toEqual(['a2']);

    expect(await deliver(event)).toBe('delivered');
    expect(await deliver(event)).toBe('delivered');
    expect(ended()).toEqual(['s1', 's2', 's3']);
    expect(saved).toEqual(['a2', 'a1']);
    expect(link.close).toHaveBeenCalledTimes(1);
  });
});

describe('a paired host, delivered again after some of its listeners failed', () => {
  const registered = new HostRegisteredDomainEvent({
    aggregateId: HOST,
    ownerUserId: testId('user-1'),
    pairingTokenId: 'token-1',
    publicKeyFingerprint: 'f'.repeat(64),
    name: 'Dev box',
    hostname: 'devbox.local',
    os: 'macos',
    reason: 'paired',
  });

  /** The email queue as BullMQ keeps it: a job id it holds is not added again. */
  function setup(failures: { email?: number; publish?: number }) {
    const { email = 0, publish = 0 } = failures;
    const jobs = new Set<string>();
    const add = vi.fn(async (_name: string, _data: unknown, options: { jobId: string }) => {
      if (add.mock.calls.length <= email) throw down();
      jobs.add(options.jobId);
    });
    const announce = vi.fn(async () => {
      if (announce.mock.calls.length <= publish) throw down();
    });
    return {
      jobs,
      announce,
      listeners: [
        new HostRegisteredDomainEventHandler(
          userRepositoryFake({ findOneById: async () => Some(storedUser(testId('user-1'))) }),
          queueFake({ add }),
          new ConfigService({ 'app.frontendUrl': 'https://app.oppenheimer.dev' }),
        ),
        new HostChangesDomainEventHandler(workspaceEventBusFake({ publish: announce })),
      ],
    };
  }

  it('sends the security email the queue refused the first time', async () => {
    const { jobs, listeners } = setup({ email: 1 });
    const deliver = await relayTo(...listeners);

    expect(await deliver(registered)).toBe('owed again');
    expect([...jobs]).toEqual([]);
    expect(await deliver(registered)).toBe('delivered');
    expect([...jobs]).toEqual([`host-paired-${HOST}`]);
  });

  it('sends one email when it is the console’s refresh that failed', async () => {
    const { jobs, announce, listeners } = setup({ publish: 1 });
    const deliver = await relayTo(...listeners);

    expect(await deliver(registered)).toBe('owed again');
    expect(await deliver(registered)).toBe('delivered');
    expect([...jobs]).toEqual([`host-paired-${HOST}`]);
    expect(announce).toHaveBeenLastCalledWith(
      { userId: 'user-1' },
      { type: 'host.changed', id: HOST },
    );
  });
});
