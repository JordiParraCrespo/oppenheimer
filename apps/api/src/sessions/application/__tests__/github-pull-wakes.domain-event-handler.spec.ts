import { describe, expect, it, vi } from 'vitest';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import type { WorkSessionEntity } from '../../domain/work-session.entity';
import { GithubPullWakesDomainEventHandler } from '../event-handlers/github-pull-wakes.domain-event-handler';
import type { SessionOwnerLoginResolver } from '../session-owner-login.resolver';
import type { SessionWakesPort } from '../session-wakes.port';

/**
 * A GitHub event on a pull request wakes each open session in its workspace
 * that watches that pull request, once per stored event; anything else wakes
 * nobody.
 */

function harness(watching: string[], ownerLogin: string | null = 'pau-g') {
  const sessions = {
    findWatchingPullForSystem: vi.fn().mockResolvedValue(
      watching.map(
        (id) =>
          ({
            id,
            createdByUserId: 'user-pau',
            checkouts: [{ githubRepoId: '821374923', repositoryFullName: 'acme-labs/xrp-mobile' }],
          }) as unknown as WorkSessionEntity,
      ),
    ),
  } as unknown as WorkSessionRepositoryPort;
  const wakes = { schedule: vi.fn().mockResolvedValue(undefined) } as unknown as SessionWakesPort;
  const logins = {
    loginOf: vi.fn().mockResolvedValue(ownerLogin),
  } as unknown as SessionOwnerLoginResolver;
  return {
    handler: new GithubPullWakesDomainEventHandler(sessions, wakes, logins),
    sessions,
    wakes,
    logins,
  };
}

const event = (overrides: Record<string, unknown> = {}) => ({
  aggregateId: 'evt-1',
  organizationId: 'org-acme',
  source: 'github',
  eventType: 'check_failed',
  subjectRef: '821374923',
  actorLogin: 'github-actions[bot]',
  actorIsOwnApp: false,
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
  // posts under its owner's login, and its own comment wakes it again.
  const comment = (actorLogin: string) =>
    event({
      eventType: 'comment',
      actorLogin,
      attributes: { number: 128, authorAssociation: 'OWNER' },
    });

  it("wakes nobody on a comment or review under the session owner's login, in any case", async () => {
    for (const own of [
      comment('pau-g'),
      comment('Pau-G'),
      event({
        eventType: 'review',
        actorLogin: 'pau-g',
        attributes: { number: 128, state: 'commented', authorAssociation: 'OWNER' },
      }),
    ]) {
      const { handler, wakes, logins } = harness(['s-1'], 'pau-g');
      await handler.handle(own);
      expect(logins.loginOf).toHaveBeenCalledWith('org-acme', 'user-pau');
      expect(wakes.schedule).not.toHaveBeenCalled();
    }
  });

  it("still wakes on someone else's comment, and when the owner's login is not known", async () => {
    for (const [wake, ownerLogin] of [
      [comment('marta-r'), 'pau-g'],
      [comment('pau-g'), null],
    ] as const) {
      const { handler, wakes } = harness(['s-1'], ownerLogin);
      await handler.handle(wake);
      expect(wakes.schedule).toHaveBeenCalledTimes(1);
    }
  });

  it("wakes on a check whoever ran it, without reading the owner's login", async () => {
    const { handler, wakes, logins } = harness(['s-1', 's-2'], 'github-actions[bot]');
    await handler.handle(event());
    expect(logins.loginOf).not.toHaveBeenCalled();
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
