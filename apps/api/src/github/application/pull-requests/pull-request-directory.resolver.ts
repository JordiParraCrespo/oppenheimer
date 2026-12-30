import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { CacheService } from '@oppenheimer/backend-cache';
import type { GithubInstallationRepositoryPort } from '../../database/github-installation.repository.port';
import type { GithubInstallationEntity } from '../../domain/github-installation.entity';
import { GITHUB_APP, GITHUB_INSTALLATION_REPOSITORY } from '../../github.di-tokens';
import type {
  GithubAppPort,
  GithubListRead,
  GithubRepository,
} from '../../infrastructure/github-app.port';
import type { GithubRefusal } from '../../infrastructure/github-pulls.port';
import { GithubAccessResolver } from '../credentials/github-access.resolver';
import { GithubUserGrantResolver } from '../credentials/github-user-grant.resolver';
import {
  installationRepositoriesKey,
  REPOSITORIES_TTL_SECONDS,
} from '../repositories/repository-cache.policy';
import type { WorkspaceRepository } from './pull-request-access.port';
import { refusalOf } from './pull-request-cache.policy';
import type { PullRequestDirectoryPort } from './pull-request-directory.port';

/**
 * The workspace's repositories, each installation's list cached briefly in
 * Redis as GitHub's own answer, and who the caller is on GitHub.
 */
@Injectable()
export class PullRequestDirectoryResolver implements PullRequestDirectoryPort {
  constructor(
    @Inject(GITHUB_INSTALLATION_REPOSITORY)
    private readonly installations: GithubInstallationRepositoryPort,
    @Inject(GITHUB_APP)
    private readonly github: GithubAppPort,
    private readonly userGrants: GithubUserGrantResolver,
    private readonly cache: CacheService,
    private readonly access: GithubAccessResolver,
  ) {}

  /**
   * Every repository the workspace's usable installations cover, then the ones
   * only the caller's own tokens open: the App reads a repository it
   * covers, so a token's copy of it is left out.
   */
  async repositories(scope: AccessScope): Promise<WorkspaceRepository[]> {
    const [installed, tokens] = await Promise.all([
      this.installedRepositories(scope),
      this.access.tokenRepositories(scope),
    ]);
    const covered = new Set(installed.map((repository) => repository.githubRepoId));
    return [...installed, ...tokens.filter((repository) => !covered.has(repository.githubRepoId))];
  }

  /**
   * Asks each installation and the caller's tokens apart, so one that fails
   * says nothing about a repository another one lists: `not_found` only when
   * every source answered and none lists it, else the failure, read as
   * `rate_limited` or `failed` (never `forbidden`, which would read as gone).
   */
  async repository(
    scope: AccessScope,
    githubRepoId: number,
  ): Promise<WorkspaceRepository | GithubRefusal> {
    const installations = (await this.installations.findAll(scope)).filter((i) => i.isUsable);
    const answers = await Promise.allSettled([
      ...installations.map((installation) =>
        this.installationRepository(installation, githubRepoId),
      ),
      this.access.tokenRepositories(scope),
    ]);
    for (const answer of answers) {
      if (answer.status !== 'fulfilled') continue;
      const found = answer.value.find((repository) => repository.githubRepoId === githubRepoId);
      if (found) return found;
    }
    const failures = answers.flatMap((answer) =>
      answer.status === 'rejected' ? [refusalOf(answer.reason)] : [],
    );
    if (failures.length === 0) return 'not_found';
    return failures.includes('rate_limited') ? 'rate_limited' : 'failed';
  }

  private async installedRepositories(scope: AccessScope): Promise<WorkspaceRepository[]> {
    const installations = (await this.installations.findAll(scope)).filter((i) => i.isUsable);
    const lists = await Promise.all(
      installations.map((installation) => this.installationRepositories(installation)),
    );
    return lists.flat();
  }

  private async installationRepositories(
    installation: GithubInstallationEntity,
  ): Promise<WorkspaceRepository[]> {
    return liveRepositoriesOf(installation, (await this.listingOf(installation)).items);
  }

  /** The one repository as this installation answers it: asked by id when its listing stopped short of it. */
  private async installationRepository(
    installation: GithubInstallationEntity,
    githubRepoId: number,
  ): Promise<WorkspaceRepository[]> {
    const { items, stoppedShort } = await this.listingOf(installation);
    const listed = items.filter((repository) => repository.githubRepoId === githubRepoId);
    if (listed.length > 0 || !stoppedShort) return liveRepositoriesOf(installation, listed);
    const unlisted = await this.access.unlistedRepository(installation, githubRepoId);
    return liveRepositoriesOf(installation, unlisted ? [unlisted] : []);
  }

  private listingOf(
    installation: GithubInstallationEntity,
  ): Promise<GithubListRead<GithubRepository>> {
    return this.cache.getOrSet(
      installationRepositoriesKey(installation.id),
      REPOSITORIES_TTL_SECONDS,
      () => this.github.listInstallationRepositories(installation.githubInstallationId),
    );
  }

  /**
   * Who the reader is on GitHub, which is what sorts a pull request into
   * theirs, asked of them, or merely watched.
   *
   * Their stored grant answers it when they have connected GitHub through the
   * console. Without one — an installation connected before the console kept a
   * user token, or an account that signs in with another provider — a
   * **personal** installation still answers it: GitHub lets nobody but the
   * account itself install an App on a user account, so the account this
   * person connected is this person. An organization's installation says
   * nothing of the kind, and is not read as identity.
   */
  async viewerLogin(scope: AccessScope): Promise<string | null> {
    const granted = await this.userGrants.loginOf(scope.userId);
    if (granted) return granted;
    const installations = await this.installations.findAll(scope);
    const personal = installations.find(
      (installation) =>
        installation.accountType === 'User' && installation.installedByUserId === scope.userId,
    )?.accountLogin;
    // A token says whose it is just as surely: GitHub answered `GET /user` with it.
    return personal ?? (await this.access.tokenLogin(scope));
  }
}

/** An installation's repositories as the workspace reads them, archived ones aside. */
function liveRepositoriesOf(
  installation: GithubInstallationEntity,
  repositories: readonly GithubRepository[],
): WorkspaceRepository[] {
  return repositories
    .filter((repository) => !repository.archived)
    .map((repository) => ({
      kind: 'installation' as const,
      installationId: installation.id,
      githubRepoId: repository.githubRepoId,
      name: repository.name,
      fullName: repository.fullName,
      defaultBranch: repository.defaultBranch,
      private: repository.private,
    }));
}
