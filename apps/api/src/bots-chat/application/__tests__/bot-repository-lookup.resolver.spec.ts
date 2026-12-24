import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { queryBusFake } from '../../../__tests__/nest-fakes.spec-support';
import { listed, repositoryAccessFake } from '../../../github/__tests__/github-ports.spec-support';
import type { RepositoryAccessPort } from '../../../github/application/repository-access.port';
import { GithubErrors } from '../../../github/domain/github.errors';
import type {
  GithubListRead,
  GithubRepository,
} from '../../../github/infrastructure/github-app.port';
import { FindInstallationsQuery } from '../../../github/queries/find-installations/find-installations.query';
import type { ListInstallationRepositoriesQuery } from '../../../github/queries/list-installation-repositories/list-installation-repositories.query';
import { BotRepositoryLookupResolver } from '../github/bot-repository-lookup.resolver';

/**
 * Which installation covers a repository, once a listing can stop before its
 * last one. What breaks this: a repository past the listing answered as not
 * covered; a public repository read by id through an installation that does not
 * cover it, over the one that does; a failed read answered as "not there".
 */
const scope = emptyScope('owner-1', 'org-1');
const repository = (githubRepoId: number, fullName: string): GithubRepository => ({
  githubRepoId,
  name: fullName.split('/')[1],
  fullName,
  defaultBranch: 'main',
  private: true,
  archived: false,
  pushedAt: null,
});
const API = repository(7, 'acme/api');
const WEB = repository(8, 'acme/web');
const notCovered = () =>
  new AppError(GithubErrors.REPOSITORY_NOT_IN_INSTALLATION, { detail: 'no' });

function setup(
  listings: Record<string, GithubListRead<GithubRepository> | Error>,
  repositoryOf?: RepositoryAccessPort['repositoryOf'],
  /** The account an installation is on, when not Acme. */
  accounts: Record<string, string> = {},
) {
  const access = repositoryAccessFake({ repositoryOf });
  const resolver = new BotRepositoryLookupResolver(
    queryBusFake(async (query: ListInstallationRepositoriesQuery | FindInstallationsQuery) => {
      if (query instanceof FindInstallationsQuery) {
        return Object.keys(listings).map((id) => ({ id, accountLogin: accounts[id] ?? 'Acme' }));
      }
      const listing = listings[query.installationId];
      if (listing instanceof Error) throw listing;
      return listing;
    }),
    access,
  );
  const find = (handle: number | string) => resolver.find(scope, Object.keys(listings), handle);
  return { access, find };
}

describe('BotRepositoryLookupResolver', () => {
  it('finds a listed repository by id, or by owner/name in any case, without asking GitHub again', async () => {
    const { access, find } = setup({ 'inst-1': listed([WEB]), 'inst-2': listed([API], true) });

    for (const handle of [7, 'Acme/API']) {
      expect(await find(handle)).toEqual({
        found: { installationId: 'inst-2', repository: API },
        failures: [],
        stoppedShort: false,
      });
    }
    expect(access.repositoryOf).not.toHaveBeenCalled();
  });

  it('asks a listing cut short for the repository by its id, in the caller’s scope', async () => {
    const { access, find } = setup(
      { 'inst-1': listed([WEB]), 'inst-2': listed([WEB], true) },
      async () => API,
    );

    expect((await find(7)).found).toEqual({ installationId: 'inst-2', repository: API });
    expect(access.repositoryOf.mock.calls).toEqual([[scope, 'inst-2', 7]]);
  });

  // Regression: GitHub answers any installation for a public repository, so the
  // bot answered on GitHub through one that is not installed there, and lost it.
  it('does not take a public repository of another account for one the installation covers', async () => {
    const down = new Error('GitHub is down');
    const other = { 'inst-1': 'Globex' };
    const coveringDown = setup(
      { 'inst-1': listed([], true), 'inst-2': down },
      async () => API,
      other,
    );
    const bothCut = setup(
      { 'inst-1': listed([], true), 'inst-2': listed([], true) },
      async () => API,
      other,
    );

    expect(await coveringDown.find(7)).toMatchObject({ found: null, failures: [down] });
    expect((await bothCut.find(7)).found?.installationId).toBe('inst-2');
  });

  it('prefers the installation that lists a repository to an earlier one that would answer for it by id', async () => {
    const { access, find } = setup(
      { 'inst-1': listed([], true), 'inst-2': listed([API]) },
      async () => API,
    );

    expect((await find(7)).found?.installationId).toBe('inst-2');
    expect(access.repositoryOf).not.toHaveBeenCalled();
  });

  it('is certain a repository is not covered once every cut-short installation refused its id', async () => {
    const { find } = setup({ 'inst-1': listed([WEB], true) }, async () => {
      throw notCovered();
    });

    expect(await find(7)).toEqual({ found: null, failures: [], stoppedShort: false });
  });

  it('says a name it did not find may be past the listing, and only when one was cut short', async () => {
    const cut = setup({ 'inst-1': listed([WEB], true) });
    const whole = setup({ 'inst-1': listed([WEB]) });

    expect(await cut.find('acme/api')).toMatchObject({ found: null, stoppedShort: true });
    expect(await whole.find('acme/api')).toMatchObject({ found: null, stoppedShort: false });
  });

  it('keeps why an installation could not be read, and still finds the repository in another', async () => {
    const down = new Error('GitHub is down');
    const other = setup({ 'inst-1': down, 'inst-2': listed([API]) });
    const byId = setup({ 'inst-1': listed([], true) }, async () => {
      throw down;
    });

    expect(await other.find(7)).toMatchObject({
      found: { installationId: 'inst-2' },
      failures: [down],
    });
    expect(await byId.find(7)).toMatchObject({ found: null, failures: [down] });
  });
});
