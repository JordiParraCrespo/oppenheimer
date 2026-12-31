import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { CacheService } from '@oppenheimer/backend-cache';
import { Clock, Duration, Time } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import type { GithubInstallationRepositoryPort } from '../../database/github-installation.repository.port';
import type { GithubInstallationEntity } from '../../domain/github-installation.entity';
import { GITHUB_APP, GITHUB_INSTALLATION_REPOSITORY } from '../../github.di-tokens';
import type { GithubAppPort, GithubRepository } from '../../infrastructure/github-app.port';
import type { GithubCredential } from '../../infrastructure/github-pulls.port';
import {
  GithubInstallationNotFoundError,
  GithubInstallationSuspendedError,
  GithubRepositoryNotInInstallationError,
  GithubUserNotConnectedError,
} from '../github-errors.factory';
import type {
  InstallationAddress,
  RepositoryAddress,
  WorkspaceRepository,
} from '../pull-requests/pull-request-access.port';
import {
  installationRepositoriesKey,
  REPOSITORIES_TTL_SECONDS,
  repositoryKey,
} from '../repositories/repository-cache.policy';
import { GithubTokenResolver } from './github-token.resolver';
import { GithubUserGrantResolver } from './github-user-grant.resolver';

/** An installation token is reused until this close to GitHub's one-hour expiry. */
const TOKEN_MARGIN = Duration.minutes(5);

/**
 * What every scoped read and write of a workspace's repositories starts from,
 * shared by the pull request and issue access: the installation, checked
 * usable in the caller's scope; the repository, checked covered by it; the
 * installation's token to read with; and the caller's own token to write
 * with. The installation tokens are kept in this process only, for most of
 * their hour, and never written anywhere: one holder, so a token minted for
 * one area serves the other.
 */
@Injectable()
export class GithubAccessResolver {
  private readonly installationTokens = new Map<number, { token: string; expiresAt: Time }>();

  constructor(
    @Inject(GITHUB_INSTALLATION_REPOSITORY)
    private readonly installations: GithubInstallationRepositoryPort,
    @Inject(GITHUB_APP)
    private readonly github: GithubAppPort,
    private readonly userGrants: GithubUserGrantResolver,
    private readonly cache: CacheService,
    private readonly tokens: GithubTokenResolver,
    private readonly clock: Clock,
  ) {}

  /**
   * The repository an address names, checked reachable: covered by the
   * installation it names, or opened by one of the caller's own tokens.
   */
  async repositoryOf(scope: AccessScope, address: RepositoryAddress): Promise<WorkspaceRepository> {
    if (address.kind === 'tokens') return this.tokenRepositoryOf(scope, address.githubRepoId);
    const installation = await this.usableInstallation(scope, address.installationId);
    const repositories = await this.cache.getOrSet(
      installationRepositoriesKey(installation.id),
      REPOSITORIES_TTL_SECONDS,
      () => this.github.listInstallationRepositories(installation.githubInstallationId),
    );
    const repository =
      repositories.items.find((candidate) => candidate.githubRepoId === address.githubRepoId) ??
      (repositories.stoppedShort
        ? await this.unlistedRepository(installation, address.githubRepoId)
        : null);
    if (!repository) {
      throw new GithubRepositoryNotInInstallationError({
        detail: `Repository ${address.githubRepoId} is not covered by this installation`,
      });
    }
    return {
      kind: 'installation',
      installationId: installation.id,
      githubRepoId: repository.githubRepoId,
      name: repository.name,
      fullName: repository.fullName,
      defaultBranch: repository.defaultBranch,
      private: repository.private,
    };
  }

  /**
   * A repository the installation's listing stopped short of, asked of GitHub by
   * its id; null when GitHub says the installation does not cover it.
   */
  async unlistedRepository(
    installation: GithubInstallationEntity,
    githubRepoId: number,
  ): Promise<GithubRepository | null> {
    try {
      return await this.cache.getOrSet(
        repositoryKey(installation.githubInstallationId, githubRepoId),
        REPOSITORIES_TTL_SECONDS,
        () => this.github.readRepository(installation.githubInstallationId, githubRepoId),
      );
    } catch (error) {
      if (error instanceof GithubRepositoryNotInInstallationError) return null;
      throw error;
    }
  }

  /**
   * What reads the repository: the installation's token, held for most of its
   * hour and counted against the installation, or the caller's own token that
   * opens it.
   */
  async readCredential(scope: AccessScope, address: RepositoryAddress): Promise<GithubCredential> {
    if (address.kind === 'tokens') {
      return this.tokens.credentialFor(
        scope.userId,
        address.githubRepoId,
        this.clock.now().toDate(),
      );
    }
    const installation = await this.usableInstallation(scope, address.installationId);
    const githubInstallationId = installation.githubInstallationId;
    const bucket = `installation:${githubInstallationId}` as const;
    const held = this.installationTokens.get(githubInstallationId);
    if (held?.expiresAt.subtract(TOKEN_MARGIN).isAfter(this.clock.now())) {
      return { token: held.token, bucket };
    }
    const minted = await this.github.mintInstallationToken(githubInstallationId);
    // An expiry GitHub sent that is no date leaves the token good for this read alone.
    if (Number.isNaN(minted.expiresAt.getTime())) {
      this.installationTokens.delete(githubInstallationId);
    } else {
      this.installationTokens.set(githubInstallationId, {
        token: minted.token,
        expiresAt: Time.fromDate(minted.expiresAt),
      });
    }
    return { token: minted.token, bucket };
  }

  /**
   * The caller's own GitHub token, counted against them (every token of
   * theirs shares one budget): every write is made in their name, never
   * anyone else's. Only a repository the App reaches is written to, which
   * the caller's {@link InstallationAddress} already says.
   */
  async writeCredential(
    userId: UserId,
    _repository: InstallationAddress,
  ): Promise<GithubCredential> {
    const actor = await this.userGrants.actorFor(userId);
    if (!actor) {
      throw new GithubUserNotConnectedError({
        detail: 'Connect GitHub from Settings so reviews, merges and issues are made in your name.',
      });
    }
    return { token: actor.token, bucket: `user:${actor.githubUserId}` };
  }

  /**
   * The installation's own token, to write as Oppenheimer's App rather than
   * as anyone: only an answer to an ask on GitHub is written this way
   * (`IssueAccessPort.addAppComment`), and GitHub marks what it posts as the
   * App's, which is what keeps it from waking anything of ours again.
   */
  appCredential(scope: AccessScope, address: InstallationAddress): Promise<GithubCredential> {
    return this.readCredential(scope, address);
  }

  /**
   * Every repository the caller's own tokens open, archived ones aside, as
   * `tokens` addresses. Empty when tokens are not configured here.
   */
  async tokenRepositories(scope: AccessScope): Promise<WorkspaceRepository[]> {
    if (!this.tokens.isConfigured()) return [];
    return (await this.tokens.repositoriesOf(scope.userId, this.clock.now().toDate())).items.map(
      (repository) => ({
        kind: 'tokens' as const,
        githubRepoId: repository.githubRepoId,
        name: repository.name,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch,
        private: repository.private,
      }),
    );
  }

  /** The login a token of the caller's belongs to, oldest token first; null when they have none. */
  async tokenLogin(scope: AccessScope): Promise<string | null> {
    return (await this.tokens.findOwn(scope.userId))[0]?.login ?? null;
  }

  private async tokenRepositoryOf(
    scope: AccessScope,
    githubRepoId: number,
  ): Promise<WorkspaceRepository> {
    const repository = await this.tokens.repositoryOf(
      scope.userId,
      githubRepoId,
      this.clock.now().toDate(),
    );
    return {
      kind: 'tokens',
      githubRepoId: repository.githubRepoId,
      name: repository.name,
      fullName: repository.fullName,
      defaultBranch: repository.defaultBranch,
      private: repository.private,
    };
  }

  async usableInstallation(
    scope: AccessScope,
    installationId: string,
  ): Promise<GithubInstallationEntity> {
    const found = await this.installations.findOneById(scope, installationId);
    if (found.isNone()) {
      throw new GithubInstallationNotFoundError({
        detail: `No GitHub installation with id ${installationId}`,
      });
    }
    const installation = found.unwrap();
    if (!installation.isUsable) {
      throw new GithubInstallationSuspendedError({
        detail: `Installation ${installation.accountLogin} is suspended or no longer installed`,
      });
    }
    return installation;
  }
}
