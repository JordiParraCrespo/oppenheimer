import type { SessionId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { repositoryAccessFake } from '../../../github/__tests__/github-ports.spec-support';
import { projectLookupFake } from '../../../projects/__tests__/projects-ports.spec-support';
import { SessionCheckoutEntity } from '../../domain/checkouts/session-checkout.entity';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import { SessionPlanFactory } from '../launch/session-plan.factory';

/**
 * Where the agent is launched. `cwdCheckoutId` is folded from the log, so refusing
 * a foreign checkout is the factory's job: it turns `cwdGithubRepoId`, what the
 * request names, into the checkout id the log records.
 */
function session() {
  return WorkSessionEntity.request({
    organizationId: testId('org-acme'),
    projectId: testId('project-1'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
  });
}

function checkout(sessionId: SessionId, githubRepoId: string, directoryName: string) {
  return SessionCheckoutEntity.create({
    id: `checkout-${githubRepoId}`,
    createdAt: new Date(),
    updatedAt: new Date(),
    props: {
      organizationId: testId('org-acme'),
      sessionId,
      installationId: 'installation-1',
      githubRepoId,
      repositoryFullName: `acme/${directoryName}`,
      storeDirectoryName: null,
      directoryName,
      mode: 'worktree',
      baseBranch: 'main',
      startCommit: null,
      branch: 'oppenheimer/xrp-mobile/bold-otter-3f9a7k',
      worktreeCreatedAt: null,
      pushedAt: null,
      removedAt: null,
    },
  });
}

describe('SessionPlanFactory.cwdCheckoutIdFor', () => {
  const factory = new SessionPlanFactory(
    repositoryAccessFake() /* repository access: not reached by this method */,
    projectLookupFake() /* project lookup: likewise */,
  );

  it('refuses to launch the agent in a repository this session does not check out', () => {
    const work = session();
    work.attachCheckout(checkout(work.id, '42', 'xrp-mobile'));

    expect(() => factory.cwdCheckoutIdFor(work, 999)).toThrow(
      expect.objectContaining({ code: 'SESSIONS_003' }),
    );
  });

  it('names the checkout of the repository the request asked for', () => {
    const work = session();
    work.attachCheckout(checkout(work.id, '42', 'xrp-mobile'));
    work.attachCheckout(checkout(work.id, '43', 'xrp-web'));

    expect(factory.cwdCheckoutIdFor(work, 43)).toBe('checkout-43');
  });

  it('falls back to the first checkout, which is the one the session was started for', () => {
    const work = session();
    work.attachCheckout(checkout(work.id, '42', 'xrp-mobile'));
    work.attachCheckout(checkout(work.id, '43', 'xrp-web'));

    expect(factory.cwdCheckoutIdFor(work, undefined)).toBe('checkout-42');
  });

  it('answers null for a session with no git at all, which is a real session', () => {
    expect(factory.cwdCheckoutIdFor(session(), undefined)).toBeNull();
  });
});
