import { MAX_SESSION_CHECKOUTS, type OrganizationId, type UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { projectLookupFake } from '../../../../projects/__tests__/projects-ports.spec-support';
import { ProjectEntity } from '../../../../projects/domain/project.entity';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import {
  sessionLaunchSpecFactoryFake,
  sessionPlanFactoryFake,
} from '../../../__tests__/sessions-collaborators.spec-support';
import { sessionDispatchFake } from '../../../__tests__/sessions-ports.spec-support';
import { SessionLoaderResolver } from '../../../application/session-loader.resolver';
import { SessionCheckoutEntity } from '../../../domain/checkouts/session-checkout.entity';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { AddCheckoutCommand } from '../add-checkout.command';
import { AddCheckoutCommandHandler } from '../add-checkout.command-handler';

/**
 * A session picks its repositories at create, up to `MAX_SESSION_CHECKOUTS`. A
 * running session has no way to take another (the wire has no frame for it), so
 * one added later is refused here, before a row is written, rather than recorded
 * and never made on the host.
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const PROJECT = ProjectEntity.createNew({
  organizationId: testId('org-acme'),
  name: 'xrp',
  slug: 'xrp',
  repositories: [],
});

function checkoutOf(work: WorkSessionEntity, index: number) {
  return SessionCheckoutEntity.createNew({
    organizationId: testId('org-acme'),
    sessionId: work.id,
    installationId: 'installation-1',
    githubRepoId: String(42 + index),
    repositoryFullName: `acme/repo-${index}`,
    directoryName: `repo-${index}`,
    baseBranch: 'main',
    branch: 'oppenheimer/swift-wren-7gyezw',
  });
}

function sessionWithRepositories(count: number) {
  const work = WorkSessionEntity.request({
    organizationId: testId('org-acme'),
    projectId: testId('project-1'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'swift-wren-7gyezw',
    agent: 'claude-code',
  });
  for (let index = 0; index < count; index++) work.attachCheckout(checkoutOf(work, index));
  return work;
}

function harness(work: WorkSessionEntity) {
  // A refused add writes nothing, so `insertCheckout` is left unanswered: reaching
  // it throws, naming itself.
  const sessions = workSessionRepositoryFake({ findOneById: async () => Some(work) });
  const added = checkoutOf(work, 99);
  const plan = sessionPlanFactoryFake({
    attachCheckout: vi.fn().mockResolvedValue(added),
  });
  const dispatch = sessionDispatchFake({
    addCheckout: vi.fn().mockResolvedValue({ delivered: true, hints: [] }),
  });
  const projects = projectLookupFake({
    findOneById: async () => Some(PROJECT),
  });
  const handler = new AddCheckoutCommandHandler(
    new SessionLoaderResolver(sessions),
    sessions,
    projects,
    dispatch,
    plan,
    sessionLaunchSpecFactoryFake(),
  );
  const add = () =>
    handler.execute(
      new AddCheckoutCommand({
        scope: SCOPE,
        sessionId: work.id,
        input: { installationId: 'installation-1', githubRepoId: 7 },
      }),
    );
  return { sessions, plan, dispatch, add, added };
}

describe('AddCheckoutCommandHandler', () => {
  it.each([1, MAX_SESSION_CHECKOUTS])(
    'refuses a repository on a running session that has %i with SESSIONS_010, writing nothing',
    async (count) => {
      const { sessions, plan, dispatch, add } = harness(sessionWithRepositories(count));

      await expect(add()).rejects.toMatchObject({ code: 'SESSIONS_010' });
      expect(plan.attachCheckout).not.toHaveBeenCalled();
      expect(sessions.insertCheckout).not.toHaveBeenCalled();
      expect(dispatch.addCheckout).not.toHaveBeenCalled();
    },
  );
});
