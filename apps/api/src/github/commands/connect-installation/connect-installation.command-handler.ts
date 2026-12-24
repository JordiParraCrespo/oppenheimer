import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  GithubInstallationAlreadyConnectedError,
  GithubInstallationNotFoundError,
} from '../../application/github-errors.factory';
import { InstallStateResolver } from '../../application/install-state.resolver';
import { InstallationClaimResolver } from '../../application/installation-claim.resolver';
import type { GithubInstallationRepositoryPort } from '../../database/github-installation.repository.port';
import { GithubInstallationEntity } from '../../domain/github-installation.entity';
import { GITHUB_INSTALLATION_REPOSITORY } from '../../github.di-tokens';
import { GithubInstallationMapper } from '../../github-installation.mapper';
import type { GithubInstallationClaim } from '../../infrastructure/github-app.port';
import { ConnectInstallationCommand } from './connect-installation.command';

/**
 * Most of this handler is the proof, in two halves, with no fallback for
 * either. The install `state` proves this console user started this install
 * in this workspace (see `InstallStateResolver`). The OAuth `code` proves
 * which GitHub account authorized; that account must see the installation and
 * control the account it is on (see `InstallationClaimResolver`).
 *
 * A claim is something a workspace *holds*: a live row elsewhere is a
 * conflict, this workspace's own disconnected row is revived, and another
 * workspace's disconnected row is history a new row sits beside.
 */
@CommandHandler(ConnectInstallationCommand)
export class ConnectInstallationCommandHandler
  implements ICommandHandler<ConnectInstallationCommand, AggregateID>
{
  constructor(
    @Inject(GITHUB_INSTALLATION_REPOSITORY)
    private readonly installations: GithubInstallationRepositoryPort,
    private readonly mapper: GithubInstallationMapper,
    private readonly installState: InstallStateResolver,
    private readonly claims: InstallationClaimResolver,
  ) {}

  async execute(command: ConnectInstallationCommand): Promise<AggregateID> {
    // First, and spent even if GitHub then fails: one state buys one attempt.
    await this.installState.redeem(command.state, command.userId, command.organizationId);
    const askedAt = new Date();
    const claim = await this.claims.prove(
      command.userId,
      command.code,
      command.githubInstallationId,
    );

    const live = await this.installations.findLiveByGithubInstallationId(
      command.githubInstallationId,
    );
    if (live.isSome()) {
      const installation = this.ownClaim(live.unwrap(), command);
      // Re-posting the redirect is how a changed repository selection, a changed
      // account name, and a changed suspension reach us.
      return this.refresh(installation, claim, command, askedAt);
    }

    const disconnected = await this.installations.findDisconnectedForOrganization(
      command.organizationId,
      command.githubInstallationId,
    );
    if (disconnected.isSome()) {
      return this.refresh(disconnected.unwrap(), claim, command, askedAt);
    }

    const installation = GithubInstallationEntity.connect({
      organizationId: command.organizationId,
      githubInstallationId: claim.githubInstallationId,
      accountLogin: claim.accountLogin,
      accountType: claim.accountType,
      repositorySelection: claim.repositorySelection,
      installedByUserId: command.userId,
      suspendedAt: claim.suspendedAt,
    });

    await this.installations.insert(installation);
    return installation.id;
  }

  /**
   * Another writer may move the row between its read and this write. One that
   * another reconnect revived is refreshed as the live row it now is; one that
   * was disconnected or uninstalled meanwhile is not brought back by a claim
   * proven before that, and the person connects again.
   */
  private async refresh(
    installation: GithubInstallationEntity,
    claim: GithubInstallationClaim,
    command: ConnectInstallationCommand,
    askedAt: Date,
  ): Promise<AggregateID> {
    const props = this.mapper.toRefreshProps(claim, command.userId);
    const from = installation.deletedAt === null ? 'live' : 'disconnected';
    installation.reconnect(props);
    if (await this.installations.saveReconnect(installation, { from, askedAt })) {
      return installation.id;
    }

    const live = await this.installations.findLiveByGithubInstallationId(
      command.githubInstallationId,
    );
    if (live.isSome()) {
      const current = this.ownClaim(live.unwrap(), command);
      current.reconnect(props);
      if (await this.installations.saveReconnect(current, { from: 'live', askedAt })) {
        return current.id;
      }
    }
    throw new GithubInstallationNotFoundError({
      detail: 'The installation was disconnected while it was being connected. Connect it again.',
    });
  }

  /** The live row, or `GITHUB_003` when another workspace holds it (a race is the unique index's). */
  private ownClaim(
    live: GithubInstallationEntity,
    command: ConnectInstallationCommand,
  ): GithubInstallationEntity {
    if (live.organizationId === command.organizationId) return live;
    throw new GithubInstallationAlreadyConnectedError({
      detail: 'Disconnect it from the workspace that holds it, or uninstall the App on GitHub.',
      extensions: { githubInstallationId: command.githubInstallationId },
    });
  }
}
