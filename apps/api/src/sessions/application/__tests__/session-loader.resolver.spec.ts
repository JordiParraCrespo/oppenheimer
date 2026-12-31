import { emptyScope } from '@oppenheimer/backend-authz';
import { Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { workSessionRepositoryFake } from '../../__tests__/session-repository.spec-support';
import { SessionCloudRunEntity } from '../../domain/cloud/session-cloud-run.entity';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import { SessionLoaderResolver } from '../session-loader.resolver';

/**
 * What a host-only command (a terminal, a checkout, a restart, a share) asks
 * first: a cloud session runs at its vendor, so it is refused with
 * `SESSIONS_039` before anything is sent anywhere; a host session passes.
 */

const SCOPE = emptyScope(testId('user-1'), testId('org-acme'));

const cloud = WorkSessionEntity.requestCloud({
  id: testId('cloud-1'),
  cloudRun: SessionCloudRunEntity.launched(
    {
      organizationId: testId('org-acme'),
      sessionId: testId('cloud-1'),
      provider: 'cursor',
      externalId: 'bc-cloud-1',
      url: null,
      repositoryUrl: 'https://github.com/acme/api',
      run: { runId: 'run-1', status: 'running', branch: null, pullRequestUrl: null, summary: null },
    },
    new Date(),
  ),
  organizationId: testId('org-acme'),
  projectId: testId('project-1'),
  createdByUserId: testId('user-1'),
  slug: 'bold-otter-3f9a7k',
  agent: 'cursor',
});

const host = WorkSessionEntity.request({
  organizationId: testId('org-acme'),
  projectId: testId('project-1'),
  createdByUserId: testId('user-1'),
  hostId: testId('host-1'),
  slug: 'calm-heron-2b8c1d',
  agent: 'claude-code',
});

function loaderOf(session: WorkSessionEntity) {
  return new SessionLoaderResolver(
    workSessionRepositoryFake({ findOneById: async () => Some(session) }),
  );
}

describe('SessionLoaderResolver.requireLiveOnHost', () => {
  it('refuses a cloud session with SESSIONS_039', async () => {
    await expect(loaderOf(cloud).requireLiveOnHost(SCOPE, cloud.id)).rejects.toMatchObject({
      code: 'SESSIONS_039',
    });
  });

  it('answers a host session with its host', async () => {
    const session = await loaderOf(host).requireLiveOnHost(SCOPE, host.id);
    expect(session.hostId).toBe('host-1');
  });
});
