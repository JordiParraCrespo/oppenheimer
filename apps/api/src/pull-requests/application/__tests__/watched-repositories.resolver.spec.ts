import type { AccessScope } from '@oppenheimer/backend-authz';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { pullRequestDirectoryFake } from '../../../github/__tests__/github-ports.spec-support';
import type { WorkspaceRepository } from '../../../github/application/pull-requests/pull-request-access.port';
import { watchedRepositoryRepositoryFake } from '../../__tests__/pull-requests-ports.spec-support';
import type { RepositoryWatch } from '../../database/watched-repository.repository.port';
import { WatchedRepositoriesResolver } from '../watched-repositories.resolver';

const SCOPE: AccessScope = {
  userId: testId('user-1'),
  organizationId: testId('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const repository = (githubRepoId: number, fullName: string): WorkspaceRepository => ({
  kind: 'installation',
  installationId: 'installation-1',
  githubRepoId,
  name: fullName.split('/')[1] as string,
  fullName,
  defaultBranch: 'main',
  private: false,
});

const MOBILE = repository(1, 'acme/xrp-mobile');
const WEB = repository(2, 'acme/xrp-web');

function resolverWith(watches: RepositoryWatch[]) {
  return new WatchedRepositoriesResolver(
    pullRequestDirectoryFake({
      repositories: vi.fn().mockResolvedValue([MOBILE, WEB]),
    }),
    watchedRepositoryRepositoryFake({ findOwn: vi.fn().mockResolvedValue(watches) }),
  );
}

// Watching is opt-in: a repository the person never picked is not watched.
// Flipping the default back would fill every new queue with every repository.
describe('WatchedRepositoriesResolver', () => {
  it('watches nothing until the person picks a repository', async () => {
    const resolver = resolverWith([]);

    expect((await resolver.all(SCOPE)).map((entry) => entry.watching)).toEqual([false, false]);
    expect(await resolver.watched(SCOPE)).toEqual([]);
  });

  it('watches exactly the repositories with a watch row', async () => {
    const resolver = resolverWith([
      { kind: 'installation', installationId: 'installation-1', githubRepoId: 2 },
    ]);

    expect(await resolver.watched(SCOPE)).toEqual([WEB]);
  });

  // The queue and the analytics ask this before anything else, so a workspace
  // that has picked no repository costs GitHub nothing: no repository listing,
  // which is what every account's first visit used to pay for.
  it('answers whether anything is watched without asking GitHub', async () => {
    const repositories = vi.fn().mockResolvedValue([MOBILE, WEB]);
    const resolver = new WatchedRepositoriesResolver(
      pullRequestDirectoryFake({ repositories }),
      watchedRepositoryRepositoryFake({ findOwn: vi.fn().mockResolvedValue([]) }),
    );

    expect(await resolver.anyWatched(SCOPE)).toBe(false);
    expect(repositories).not.toHaveBeenCalled();
  });

  it('sees a watch row as something watched', async () => {
    const resolver = resolverWith([
      { kind: 'installation', installationId: 'installation-1', githubRepoId: 2 },
    ]);

    expect(await resolver.anyWatched(SCOPE)).toBe(true);
  });
});
