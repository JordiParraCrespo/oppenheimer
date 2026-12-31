import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { emptyScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { commandBusFake } from '../../__tests__/nest-fakes.spec-support';
import { hostVitalsFake } from '../../hosts/__tests__/hosts-ports.spec-support';
import { AutomationRunEntity } from '../domain/runs/automation-run.entity';
import { SessionRunTarget } from '../infrastructure/session-run-target.adapter';
import { sessionAutomation, sessionRevision } from './automation-rows.spec-support';
import {
  automationRepositoryFake,
  automationRunRepositoryFake,
} from './automations-ports.spec-support';

/**
 * The slot a run takes is reserved, not inferred from a count.
 *
 * The overlap and capacity guards weigh counts, and a count is only true until
 * something acts on it. The queue dispatches four runs at once: measured on a
 * real stack, ten manual runs of an automation whose overlap policy is `skip`
 * — one live run, by definition — started **four** sessions, one per worker,
 * because all four read the same counts before any had a session to be counted
 * by. With the reservation, the same burst starts one.
 *
 * The reservation is `claimedAt`, deliberately not another `outcome`: a run
 * that has claimed is still `pending`, so every client's view of the state
 * machine is unchanged and "dispatched implies a session" keeps holding. That
 * property is what the first version of this fix broke, and what the API's own
 * e2e caught.
 *
 * These pin the SQL, because the whole fix is which rows the guards count and
 * under what lock; a unit test of the entity would pass either way.
 */
const repository = readFileSync(
  fileURLToPath(new URL('../database/automation-run.repository.ts', import.meta.url)),
  'utf8',
);

const LIMITS = {
  maxRunsPerAutomationHour: 4,
  maxRunsPerWorkspaceHour: 40,
  liveRunsPerHost: 4,
  overlap: 'skip' as const,
  staleTtlSeconds: 3_600,
  missedGraceSeconds: 600,
  maxRunSeconds: 3_600,
  diskFloorBytes: 0,
};

function firedRun(automationId: string, now: Date): AutomationRunEntity {
  return AutomationRunEntity.fire(
    {
      organizationId: 'org-1',
      automationId,
      revisionId: 'revision-3',
      triggerId: null,
      cause: 'manual',
      causeKey: 'manual:1',
      causeSummary: { label: 'Nightly', text: '', eventType: 'manual' },
      inboundEventId: null,
      scheduledFor: null,
      requestedByUserId: 'user-1',
    },
    now,
  );
}

describe('reserving an automation run’s slot', () => {
  it('counts a fresh claim towards the guards, while the run is still pending', () => {
    expect(repository).toContain(`run."outcome" = 'pending' AND run."claimedAt" >= $5`);
  });

  it('takes its locks before it counts, so two dispatches cannot both pass', () => {
    const claim = repository.slice(repository.indexOf('async claimSlot'));
    const lock = claim.indexOf('lockDispatch(manager');
    const count = claim.indexOf('SELECT\n           count(*)');
    expect(lock).toBeGreaterThan(-1);
    expect(count).toBeGreaterThan(-1);
    expect(lock).toBeLessThan(count);
  });

  it('writes the claim only while the run is still pending', () => {
    // Two workers reaching the update means the second writes nothing and is
    // told so, rather than overwriting the winner's reservation.
    expect(repository).toContain(`WHERE "id" = $1 AND "outcome" = 'pending'`);
  });

  it('honours a claim only while it is fresh, so a dead process frees its slot', async () => {
    const now = new Date('2028-02-29T00:01:00.000Z');
    const runs = automationRunRepositoryFake({
      countLiveForAutomation: async () => 0,
      claimSlot: async () => false,
    });
    const automations = automationRepositoryFake({
      findOneClaimedByRunForSystem: async () => None,
    });
    const target = new SessionRunTarget(runs, automations, hostVitalsFake(), commandBusFake());
    const automation = sessionAutomation({
      target: {
        kind: 'session',
        projectId: 'project-1',
        revision: { ...sessionRevision(), place: 'cursor', hostId: null, agent: 'cursor' },
      },
    });

    const decision = await target.decide({
      run: firedRun(automation.id, now),
      automation,
      scope: emptyScope('user-1', 'org-1'),
      limits: LIMITS,
      event: null,
      now,
    });

    // Two minutes back, over the leap day's midnight; the run limit an hour back.
    expect(runs.claimSlot).toHaveBeenCalledWith(
      expect.objectContaining({
        claimFloor: new Date('2028-02-28T23:59:00.000Z'),
        liveSince: new Date('2028-02-28T23:01:00.000Z'),
        now,
      }),
    );
    expect(decision).toEqual({ kind: 'defer', until: new Date('2028-02-29T00:01:05.000Z') });
  });

  // What breaks this: a stopped automation's run creating a host session because it once held a slot.
  it.each(['host', 'claude-cloud'] as const)(
    'recovers nothing, and asks for nothing, for a claim to launch on %s',
    async (place) => {
      const claimed = sessionAutomation({
        target: {
          kind: 'session',
          projectId: 'project-1',
          revision: { ...sessionRevision(), place, hostId: 'host-1', agent: 'claude-code' },
        },
      });
      const now = new Date();
      const target = new SessionRunTarget(
        automationRunRepositoryFake(),
        automationRepositoryFake({ findOneClaimedByRunForSystem: async () => Some(claimed) }),
        hostVitalsFake(),
        commandBusFake(),
      );

      await expect(
        target.recover({
          run: firedRun(claimed.id, now),
          automation: claimed,
          scope: emptyScope('user-1', 'org-1'),
          limits: LIMITS,
          event: null,
          now,
        }),
      ).resolves.toBeNull();
    },
  );

  it('is namespaced per host and per automation, so others dispatch in parallel', () => {
    expect(repository).toContain(`hashtext('automation-dispatch:' || $1::text)`);
  });
});
