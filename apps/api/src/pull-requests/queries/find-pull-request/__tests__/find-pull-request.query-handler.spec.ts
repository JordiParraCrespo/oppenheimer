import type { AccessScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  pullRequestDirectoryFake,
  pullRequestReadFake,
} from '../../../../github/__tests__/github-ports.spec-support';
import { ciFindingRepositoryFake } from '../../../__tests__/pull-requests-ports.spec-support';
import { openSnapshot } from '../../../__tests__/stored-pull-request.spec-support';
import { CiFindingEntity } from '../../../domain/ci-finding.entity';
import { CiFindingResponseMapper } from '../../../dtos/ci-finding-response.mapper';
import { PullRequestResponseMapper } from '../../../dtos/pull-request-response.mapper';
import { FindPullRequestQuery } from '../find-pull-request.query';
import { FindPullRequestQueryHandler } from '../find-pull-request.query-handler';

/**
 * A pull request's briefing carries what its failing checks came to, for the
 * commit GitHub shows as the head now: a diagnosis of an older commit under a
 * new push would send someone to fix what is already fixed.
 */
const scope: AccessScope = {
  userId: testId('user-1'),
  organizationId: testId('org-1'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

describe('FindPullRequestQueryHandler', () => {
  it('answers GitHub’s detail with the diagnoses of the head commit', async () => {
    const snapshot = openSnapshot(7);
    const finding = CiFindingEntity.record({
      organizationId: testId('org-1'),
      githubRepoId: 1,
      number: 7,
      headSha: snapshot.pull.headSha,
      check: 'lint',
      rootCause: 'An unused import',
      relation: 'this_change',
      flake: 'real',
      action: 'fix_here',
      next: 'Remove it',
      confidence: 'high',
      evidence: ['src/a.ts:1'],
      recordedByUserId: null,
      recordedByBotId: null,
    });
    const findings = ciFindingRepositoryFake({ findForHead: async () => [finding] });
    const mapper = new PullRequestResponseMapper();
    const findingMapper = new CiFindingResponseMapper();
    const now = new Date('2026-12-19T10:00:00Z');

    const answer = await new FindPullRequestQueryHandler(
      pullRequestReadFake({ pullRequest: async () => snapshot }),
      pullRequestDirectoryFake({ viewerLogin: async () => 'ana' }),
      mapper,
      findings,
      findingMapper,
      new FakeClock(Time.fromDate(now)),
    ).execute(
      new FindPullRequestQuery({ scope, address: { kind: 'tokens', githubRepoId: 1, number: 7 } }),
    );

    expect(answer).toStrictEqual(
      mapper.toDetail(snapshot, 'ana', now, [findingMapper.toResponse(finding)]),
    );
    expect(findings.findForHead).toHaveBeenCalledWith(scope, {
      githubRepoId: 1,
      number: 7,
      headSha: 'sha7',
    });
  });
});
