import { Logger } from '@nestjs/common';
import { AppError, Duration, Time } from '@oppenheimer/backend-core';
import type { SessionId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { cloudRunsFake } from '../../../cloud-agents/__tests__/cloud-agents-ports.spec-support';
import type { CloudRunsPort } from '../../../cloud-agents/application/cloud-runs.port';
import { CloudAgentErrors } from '../../../cloud-agents/domain/cloud-agents.errors';
import { workSessionRepositoryFake } from '../../__tests__/session-repository.spec-support';
import { SessionCloudRunEntity } from '../../domain/cloud/session-cloud-run.entity';
import { mintSessionSlug } from '../../domain/naming/session-slug.policy';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import { CloudSessionSyncResolver } from '../cloud/cloud-session-sync.resolver';

/**
 * A read brings cloud sessions up to date with their vendor on a budget, on
 * the launcher's key: the stalest few working ones of a page, and a vendor
 * that fails leaves the session as last heard of. Which statuses write which
 * entries is the policy's (`cloud-session-sync.policy.spec.ts`).
 */

const NOW = new Date('2026-10-27T12:00:00Z');

function cloudSession(minutesAgo: number, status: 'running' | 'finished' = 'running') {
  const id = testId<SessionId>(`session-${minutesAgo}-${status}`);
  return WorkSessionEntity.requestCloud({
    id,
    cloudRun: SessionCloudRunEntity.launched(
      {
        organizationId: testId('org-acme'),
        sessionId: id,
        provider: 'cursor',
        externalId: `bc-${id}`,
        url: null,
        repositoryUrl: 'https://github.com/acme/api',
        run: { runId: 'run-1', status, branch: null, pullRequestUrl: null, summary: null },
      },
      Time.fromDate(NOW).subtract(Duration.minutes(minutesAgo)).toDate(),
    ),
    organizationId: testId('org-acme'),
    projectId: testId('project-1'),
    createdByUserId: testId('launcher'),
    slug: mintSessionSlug(),
    agent: 'cursor',
  });
}

function setup(read: CloudRunsPort['read']) {
  const runs = cloudRunsFake({ read });
  const sessions = workSessionRepositoryFake({
    saveCloudRunIf: async () => true,
    appendEvents: async () => ({ accepted: [], rejected: [], appended: [] }),
  });
  const resolver = new CloudSessionSyncResolver(runs, sessions);
  return { resolver, runs, sessions };
}

const finished = async () => ({
  runId: 'run-1',
  status: 'finished' as const,
  branch: 'cursor/fix',
  pullRequestUrl: null,
  summary: 'Done.',
});

describe('CloudSessionSyncResolver', () => {
  it('asks about the stalest three working sessions of a page, on each launcher’s key', async () => {
    const page = [1, 5, 2, 4, 3].map((minutes) => cloudSession(minutes));
    page.push(cloudSession(9, 'finished'));
    const { resolver, runs } = setup(finished);

    await resolver.syncPage(page, NOW);

    const asked = vi.mocked(runs.read).mock.calls.map(([, , externalId]) => externalId);
    expect(asked.sort()).toEqual(
      ['bc-session-5-running', 'bc-session-4-running', 'bc-session-3-running'].sort(),
    );
    expect(vi.mocked(runs.read).mock.calls[0][0]).toEqual({
      organizationId: 'org-acme',
      userId: 'launcher',
    });
  });

  it('writes the run and the entries its status owes the log', async () => {
    const session = cloudSession(5);
    const { resolver, sessions } = setup(finished);

    await resolver.syncOne(session, NOW);

    expect(sessions.saveCloudRunIf).toHaveBeenCalledWith(session.cloudRun, 'run-1');
    expect(session.cloudRun).toMatchObject({ status: 'finished', branch: 'cursor/fix' });
    expect(sessions.appendEvents.mock.calls[0][1].map((e) => e.idempotencyKey)).toEqual([
      'cloud:run-1:started',
      'cloud:run-1:observed:done',
    ]);
  });

  it('leaves a session as last heard of when its vendor fails, and asks nothing heard of just now', async () => {
    const { resolver, sessions, runs } = setup(async () => {
      throw new AppError(CloudAgentErrors.RATE_LIMITED);
    });

    await expect(resolver.syncOne(cloudSession(5), NOW)).resolves.toBeUndefined();
    expect(sessions.saveCloudRunIf).not.toHaveBeenCalled();
    expect(sessions.appendEvents).not.toHaveBeenCalled();

    vi.mocked(runs.read).mockClear();
    await resolver.syncOne(cloudSession(0), NOW);
    expect(runs.read).not.toHaveBeenCalled();
  });

  // The vendor's words can repeat the prompt the run was launched with.
  it('logs a refusal once by its codes, never in the vendor’s words', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { resolver } = setup(async () => {
      throw new AppError(CloudAgentErrors.REQUEST_REFUSED, {
        detail: 'Cursor: cannot run "fix the payroll for Ana"',
        extensions: { upstreamCode: 'usage_limit_exceeded' },
      });
    });
    const session = cloudSession(5);

    await resolver.syncOne(session, NOW);

    expect(warn.mock.calls).toStrictEqual([
      [
        {
          message: 'A cloud session could not be synced; showing what was last heard',
          sessionId: session.id,
          provider: 'cursor',
          code: CloudAgentErrors.REQUEST_REFUSED.code,
          upstreamCode: 'usage_limit_exceeded',
        },
      ],
    ]);
    warn.mockRestore();
  });
});
