import type { AccessScope } from '@oppenheimer/backend-authz';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { watchedRepositoriesResolverFake } from '../../../__tests__/pull-requests-collaborators.spec-support';
import {
  pullRequestRepositoryFake,
  pullRequestSyncJobsFake,
  watchedRepositoryRepositoryFake,
} from '../../../__tests__/pull-requests-ports.spec-support';
import { REPO, repositoryOf } from '../../../__tests__/stored-pull-request.spec-support';
import { SetRepositoryWatchCommand } from '../set-repository-watch.command';
import { SetRepositoryWatchCommandHandler } from '../set-repository-watch.command-handler';

/**
 * Watching a repository: the watch is kept, its pull requests are tracked for
 * the caller's workspace and their first sync asked for at once. Whatever is
 * refused writes nothing: a fake throws on a call no answer was given for.
 */
const SCOPE: AccessScope = {
  userId: testId('user-1'),
  organizationId: testId('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function setup() {
  const watches = watchedRepositoryRepositoryFake({ watch: async () => undefined });
  const pulls = pullRequestRepositoryFake({ track: async () => undefined });
  const jobs = pullRequestSyncJobsFake({ reconcile: async () => undefined });
  const watched = watchedRepositoriesResolverFake({
    all: async () => [{ repository: repositoryOf(), watching: false }],
  });
  const handler = new SetRepositoryWatchCommandHandler(watched, watches, pulls, jobs);
  const watch = (scope: AccessScope, githubRepoId: number) =>
    handler.execute(
      new SetRepositoryWatchCommand({
        scope,
        repository: repositoryOf(githubRepoId),
        watching: true,
      }),
    );
  return { watches, pulls, jobs, watch };
}

describe('SetRepositoryWatchCommandHandler', () => {
  it("tracks a watched repository for the scope's workspace and starts its sync", async () => {
    const { watches, pulls, jobs, watch } = setup();

    await watch(SCOPE, REPO);

    expect(watches.watch).toHaveBeenCalledExactlyOnceWith(SCOPE, repositoryOf());
    expect(pulls.track).toHaveBeenCalledExactlyOnceWith('org-acme', REPO);
    expect(jobs.reconcile).toHaveBeenCalledExactlyOnceWith('org-acme', REPO);
  });

  // What breaks this: any repository id watched on the caller's word, and synced.
  it('refuses a repository the workspace does not cover, and watches nothing', async () => {
    const { watches, pulls, jobs, watch } = setup();

    await expect(watch(SCOPE, REPO + 1)).rejects.toMatchObject({ code: 'GITHUB_010' });

    expect(watches.watch).not.toHaveBeenCalled();
    expect(pulls.track).not.toHaveBeenCalled();
    expect(jobs.reconcile).not.toHaveBeenCalled();
  });

  it('refuses a scope without a workspace, and watches nothing', async () => {
    const { watches, pulls, jobs, watch } = setup();

    await expect(watch({ ...SCOPE, organizationId: null }, REPO)).rejects.toMatchObject({
      code: 'PULLS_001',
    });

    expect(watches.watch).not.toHaveBeenCalled();
    expect(pulls.track).not.toHaveBeenCalled();
    expect(jobs.reconcile).not.toHaveBeenCalled();
  });
});
