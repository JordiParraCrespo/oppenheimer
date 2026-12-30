import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { RepositoryAccessPort } from '../../../github/application/repositories/repository-access.port';
import { REPOSITORY_ACCESS } from '../../../github/github.di-tokens';
import type { HostAccessPort } from '../../../hosts/application/access/host-access.port';
import type { HostKeyPort } from '../../../hosts/application/credentials/host-key.port';
import { HOST_ACCESS, HOST_KEY } from '../../../hosts/hosts.di-tokens';
import { RepositoryTokenFactory } from '../../application/launch/repository-token.factory';
import type { SessionDispatchPort } from '../../application/launch/session-dispatch.port';
import { SessionNoActiveOrganizationError } from '../../application/session-errors.factory';
import { SESSION_DISPATCH } from '../../sessions.di-tokens';
import { PrepareSessionCommand } from './prepare-session.command';

export interface PrepareSessionResult {
  hints: string[];
}

/**
 * Gets a host ready for the session a person is composing: each repository
 * cloned or fetched there and a spare worktree made, so the create that follows
 * cuts a branch from a checkout that already exists.
 *
 * The checks are a create's — a host the caller may use, a repository the
 * installation covers — and nothing is written. The token the host's git needs
 * is minted here for that repository alone and sealed to the host's key before
 * it leaves: a credential ask names a session, and there is none yet. A host that is offline, or whose runner predates the frame, gets
 * nothing and the create does the work as it always has.
 */
@CommandHandler(PrepareSessionCommand)
export class PrepareSessionCommandHandler
  implements ICommandHandler<PrepareSessionCommand, PrepareSessionResult>
{
  constructor(
    @Inject(HOST_ACCESS)
    private readonly hosts: HostAccessPort,
    @Inject(HOST_KEY)
    private readonly keys: HostKeyPort,
    @Inject(REPOSITORY_ACCESS)
    private readonly repositories: RepositoryAccessPort,
    @Inject(SESSION_DISPATCH)
    private readonly dispatch: SessionDispatchPort,
    private readonly tokens: RepositoryTokenFactory,
  ) {}

  async execute(command: PrepareSessionCommand): Promise<PrepareSessionResult> {
    const { scope, input } = command;
    // The stores are warmed under the workspace the session will be in.
    if (!scope.organizationId) throw new SessionNoActiveOrganizationError();
    await this.hosts.assertUsable(scope, input.hostId);
    // Asked before a token is minted: a host that cannot take one gets none.
    const refusal = this.dispatch.prepareRefusal(input.hostId);
    if (refusal) return { hints: [refusal] };
    if (!(await this.keys.publicKeyOf(input.hostId))) return { hints: ['host_offline'] };

    const hints = new Set<string>();
    for (const checkout of input.checkouts) {
      const repository = await this.repositories.repositoryOf(
        scope,
        checkout.installationId,
        checkout.githubRepoId,
      );
      const token = await this.tokens.sealed(
        input.hostId,
        checkout.installationId,
        checkout.githubRepoId,
      );
      if (!token) return { hints: ['host_offline'] };
      const outcome = this.dispatch.prepare(input.hostId, {
        workspaceId: scope.organizationId,
        githubRepoId: checkout.githubRepoId,
        repositoryFullName: repository.fullName,
        baseBranch: checkout.baseBranch ?? repository.defaultBranch,
        sealed: token.sealed,
        expiresAt: token.expiresAt,
      });
      for (const hint of outcome.hints) hints.add(hint);
    }
    return { hints: [...hints] };
  }
}
