import { systemClock } from '@oppenheimer/backend-core';
import type { OrganizationId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import {
  sessionBatches,
  workSessionRepositoryFake,
} from '../../__tests__/session-repository.spec-support';
import { storedSession } from '../../__tests__/session-rows.spec-support';
import { sessionOwnerGithubResolverFake } from '../../__tests__/sessions-collaborators.spec-support';
import { sessionWakesFake } from '../../__tests__/sessions-ports.spec-support';
import { SessionCheckoutEntity } from '../../domain/checkouts/session-checkout.entity';
import { GithubPullWakesDomainEventHandler } from '../event-handlers/github-pull-wakes.domain-event-handler';

/**
 * A GitHub event on a pull request wakes each open session in its workspace
 * that watches that pull request, once per stored event; anything else wakes
 * nobody.
 */

function harness(watching: string[], ownerIds: string[] = ['5101']) {
  const sessions = workSessionRepositoryFake({
    findWatchingPullForSystem: () =>
      sessionBatches(
        ...watching.map((id) => [
          storedSession(testId(id), {
            organizationId: testId('org-acme'),
            createdByUserId: testId('user-pau'),
            checkouts: [
              SessionCheckoutEntity.createNew({
                organizationId: testId('org-acme'),
                sessionId: testId(id),
                installationId: 'installation-1',
                githubRepoId: '821374923',
                repositoryFullName: 'acme-labs/xrp-mobile',
                directoryName: 'xrp-mobile',
                baseBranch: 'main',
                branch: 'fix/env',
              }),
            ],
          }),
        ]),
      ),
  });
  const wakes = sessionWakesFake({ schedule: vi.fn().mockResolvedValue(undefined) });
  const owners = sessionOwnerGithubResolverFake({
    idsOf: vi.fn().mockResolvedValue(ownerIds),
  });
  return {
    handler: new GithubPullWakesDomainEventHandler(sessions, wakes, owners, systemClock),
    sessions,
    wakes,
    owners,
  };
}

const event = (overrides: Record<string, unknown> = {}) => ({
  aggregateId: 'evt-1',
  organizationId: testId<OrganizationId>('org-acme'),
  source: 'github',
  eventType: 'check_failed',
  subjectRef: '821374923',
  actorLogin: 'github-actions[bot]',
  actorIsOwnApp: false,
  actorId: '41898282',
  attributes: { number: 128, branch: 'fix/env', conclusion: 'failure', check: 'GitHub Actions' },
  metadata: { correlationId: 'corr-1', timestamp: Date.now() },
  ...overrides,
});

describe('GithubPullWakesDomainEventHandler', () => {
  it('wakes every session watching the pull request, keyed by the event', async () => {
    const { handler, sessions, wakes } = harness(['s-1', 's-2']);
    await handler.handle(event());
    expect(sessions.findWatchingPullForSystem).toHaveBeenCalledWith('org-acme', '821374923', 128);
    const scheduled = vi.mocked(wakes.schedule).mock.calls.map(([wake]) => wake);
    expect(scheduled).toEqual([
      expect.objectContaining({
        sessionId: 's-1',
        wakeId: 'gh-evt-1',
        source: 'github',
        attempt: 0,
      }),
      expect.objectContaining({ sessionId: 's-2', wakeId: 'gh-evt-1' }),
    ]);
    expect(scheduled[0]?.text).toContain(
      'Pull request #128 of acme-labs/xrp-mobile: checks failed (GitHub Actions)',
    );
    // The command names the repository: a session with several checkouts runs above them.
    expect(scheduled[0]?.text).toContain('`gh pr view 128 --repo acme-labs/xrp-mobile --comments`');
  });

  // The harness hands each session out in a batch of its own.
  it('wakes the other sessions when one wake cannot be staged, then answers the failure', async () => {
    const { handler, wakes } = harness(['s-1', 's-2']);
    wakes.schedule.mockRejectedValueOnce(new Error('the outbox is down'));

    await expect(handler.handle(event())).rejects.toThrow('the outbox is down');
    expect(wakes.schedule.mock.calls.map(([wake]) => wake.sessionId)).toEqual(['s-1', 's-2']);
  });

  it('wakes nobody for our own app, an event that names no pull request, or one that is not a wake', async () => {
    for (const quiet of [
      event({ actorIsOwnApp: true }),
      event({ attributes: { conclusion: 'failure', number: null } }),
      event({ eventType: 'push' }),
      event({ source: 'gmail' }),
    ]) {
      const { handler, sessions, wakes } = harness(['s-1']);
      await handler.handle(quiet);
      expect(sessions.findWatchingPullForSystem).not.toHaveBeenCalled();
      expect(wakes.schedule).not.toHaveBeenCalled();
    }
  });
});

describe("GithubPullWakesDomainEventHandler, the owner's own words", () => {
  // The regression: an agent comments on its pull request with `gh`, which
  // posts as its owner's GitHub account, and its own comment wakes it again.
  const comment = (actorId: string | null, actorLogin = 'pau-g') =>
    event({
      eventType: 'comment',
      actorLogin,
      actorId,
      attributes: { number: 128, authorAssociation: 'OWNER' },
    });

  it("wakes nobody on a comment or review by one of the session owner's GitHub accounts", async () => {
    for (const own of [
      comment('5101'),
      // Matched by id: a login the owner has since renamed changes nothing.
      comment('5101', 'pau-renamed'),
      event({
        eventType: 'review',
        actorLogin: 'pau-g',
        actorId: '5101',
        attributes: { number: 128, state: 'commented', authorAssociation: 'OWNER' },
      }),
    ]) {
      const { handler, wakes, owners } = harness(['s-1'], ['5101', '7702']);
      await handler.handle(own);
      expect(owners.idsOf).toHaveBeenCalledWith('user-pau');
      expect(wakes.schedule).not.toHaveBeenCalled();
    }
  });

  it("still wakes on someone else's comment, even under the owner's old login, and when no id is known", async () => {
    for (const [wake, ownerIds] of [
      // Whoever took the login the owner gave up is someone else.
      [comment('9999', 'pau-g'), ['5101']],
      [comment('5101'), []],
      // An event stored before the id was kept names none.
      [comment(null), ['5101']],
    ] as const) {
      const { handler, wakes } = harness(['s-1'], [...ownerIds]);
      await handler.handle(wake);
      expect(wakes.schedule).toHaveBeenCalledTimes(1);
    }
  });

  it("wakes on a check whoever ran it, without reading the owner's accounts", async () => {
    const { handler, wakes, owners } = harness(['s-1', 's-2'], ['41898282']);
    await handler.handle(event());
    expect(owners.idsOf).not.toHaveBeenCalled();
    expect(wakes.schedule).toHaveBeenCalledTimes(2);
  });
});

describe('GithubPullWakesDomainEventHandler, delivered by the outbox', () => {
  // The regression: a wake whose stage failed, swallowed by the listener, so
  // the outbox marked the event delivered and the session was never woken.
  it('lets a failure reach the outbox relay, which delivers the event again', () => {
    const listeners = Reflect.getMetadata(
      'EVENT_LISTENER_METADATA',
      GithubPullWakesDomainEventHandler.prototype.handle,
    );
    expect(listeners).toEqual([
      { event: 'ExternalEventReceivedDomainEvent', options: { suppressErrors: false } },
    ]);
  });
});
