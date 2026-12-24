import { Inject, Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import type { RepositoryAccessPort } from '../../../github/application/repository-access.port';
import { GithubErrors } from '../../../github/domain/github.errors';
import type { GithubInstallationEntity } from '../../../github/domain/github-installation.entity';
import { REPOSITORY_ACCESS } from '../../../github/github.di-tokens';
import type { GithubListRead } from '../../../github/infrastructure/github-app.port';
import { FindInstallationsQuery } from '../../../github/queries/find-installations/find-installations.query';
import { ListInstallationRepositoriesQuery } from '../../../github/queries/list-installation-repositories/list-installation-repositories.query';
import type { RepositoryView } from './bot-github-text.policy';

/** A repository as the bot names it: GitHub's id, or `owner/name`. */
export type RepositoryHandle = number | string;

export interface RepositoryLookup {
  found: { installationId: string; repository: RepositoryView } | null;
  /** Why each installation that could not be read was not. */
  failures: unknown[];
  /** Not found by name, and a listing ended before its last repository: it may still exist. */
  stoppedShort: boolean;
}

/**
 * Which of some installations covers a repository, read in the caller's scope.
 * The listings are read first. One that stopped short of the repository is then
 * asked for it by id. GitHub also answers that for a public repository the
 * installation does not cover, so the answer counts only when the repository
 * is of the account the installation is on. GitHub is not asked by name: a
 * name past the listing is `stoppedShort`.
 */
@Injectable()
export class BotRepositoryLookupResolver {
  constructor(
    private readonly queries: QueryBus,
    @Inject(REPOSITORY_ACCESS) private readonly access: RepositoryAccessPort,
  ) {}

  async find(
    scope: AccessScope,
    installationIds: readonly string[],
    handle: RepositoryHandle,
  ): Promise<RepositoryLookup> {
    const reads = await Promise.allSettled(
      installationIds.map((installationId) => this.listing(scope, installationId)),
    );
    const failures: unknown[] = [];
    const cutShort: string[] = [];
    for (const [at, read] of reads.entries()) {
      const installationId = installationIds[at];
      if (read.status === 'rejected') {
        failures.push(read.reason);
        continue;
      }
      const repository = read.value.items.find((candidate) => matches(candidate, handle));
      if (repository)
        return { found: { installationId, repository }, failures, stoppedShort: false };
      if (read.value.stoppedShort) cutShort.push(installationId);
    }
    if (typeof handle === 'string') {
      return { found: null, failures, stoppedShort: cutShort.length > 0 };
    }
    const accounts = cutShort.length > 0 ? await this.accounts(scope) : new Map<string, string>();
    for (const installationId of cutShort) {
      try {
        const repository = await this.access.repositoryOf(scope, installationId, handle);
        if (ownerOf(repository) !== accounts.get(installationId)) continue;
        return { found: { installationId, repository }, failures, stoppedShort: false };
      } catch (error) {
        if (!isNotCovered(error)) failures.push(error);
      }
    }
    return { found: null, failures, stoppedShort: false };
  }

  /** The account each installation is on, by the installation's id, in lower case. */
  private async accounts(scope: AccessScope): Promise<Map<string, string>> {
    const installations = await this.queries.execute<
      FindInstallationsQuery,
      GithubInstallationEntity[]
    >(new FindInstallationsQuery({ scope }));
    return new Map(installations.map(({ id, accountLogin }) => [id, accountLogin.toLowerCase()]));
  }

  private listing(
    scope: AccessScope,
    installationId: string,
  ): Promise<GithubListRead<RepositoryView>> {
    return this.queries.execute<ListInstallationRepositoriesQuery, GithubListRead<RepositoryView>>(
      new ListInstallationRepositoriesQuery({ scope, installationId }),
    );
  }
}

function ownerOf(repository: RepositoryView): string {
  return repository.fullName.split('/')[0].toLowerCase();
}

function matches(repository: RepositoryView, handle: RepositoryHandle): boolean {
  return typeof handle === 'number'
    ? repository.githubRepoId === handle
    : repository.fullName.toLowerCase() === handle.toLowerCase();
}

function isNotCovered(error: unknown): boolean {
  return (
    error instanceof AppError && error.code === GithubErrors.REPOSITORY_NOT_IN_INSTALLATION.code
  );
}
