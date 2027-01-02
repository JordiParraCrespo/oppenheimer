import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { AppError, Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { GMAIL_ACCOUNTS_MAX, type OrganizationId } from '@oppenheimer/shared';
import { GmailConnectStateResolver } from '../../application/gmail-connect-state.resolver';
import {
  MailGmailAccountLimitReachedError,
  MailGmailGrantRefusedError,
  MailGmailNotConfiguredError,
} from '../../application/mail-errors.factory';
import type { GmailConnectionRepositoryPort } from '../../database/gmail-connection.repository.port';
import { defaultGmailLabel } from '../../domain/gmail-accounts.policy';
import { GmailConnectionEntity, type GmailGrantProps } from '../../domain/gmail-connection.entity';
import {
  GMAIL_SCOPE,
  type GmailGrant,
  type GmailProviderPort,
} from '../../infrastructure/gmail-provider.port';
import type { TokenSealerPort } from '../../infrastructure/token-sealer.port';
import {
  GMAIL_CONNECTION_REPOSITORY,
  GMAIL_PROVIDER,
  MAIL_TOKEN_SEALER,
} from '../../mail.di-tokens';
import { ConnectGmailCommand } from './connect-gmail.command';

/**
 * Finishes connecting a Gmail account: the state is spent first, so a stolen
 * redirect cannot be replayed, then the code is exchanged once. A grant
 * without a refresh token, without the Gmail permission or without an ID
 * token (which says which account it is) is refused rather than stored.
 *
 * An account the person already connected is reconnected in place, keeping
 * its label; any other is a new connection, up to five, named after its
 * address until the person renames it.
 */
@CommandHandler(ConnectGmailCommand)
export class ConnectGmailCommandHandler
  implements ICommandHandler<ConnectGmailCommand, AggregateID>
{
  constructor(
    @Inject(GMAIL_PROVIDER)
    private readonly provider: GmailProviderPort,
    @Inject(MAIL_TOKEN_SEALER)
    private readonly sealer: TokenSealerPort,
    @Inject(GMAIL_CONNECTION_REPOSITORY)
    private readonly connections: GmailConnectionRepositoryPort,
    private readonly states: GmailConnectStateResolver,
    private readonly clock: Clock,
  ) {}

  async execute({ scope, input }: ConnectGmailCommand): Promise<AggregateID> {
    requireTenant(scope);
    if (!this.provider.isConfigured() || !this.sealer.isConfigured()) {
      throw new MailGmailNotConfiguredError();
    }
    await this.states.redeem(input.state, scope.userId, scope.organizationId);

    const grant = await this.exchange(input.code);
    if (!grant.refreshToken || !grant.scopes.includes(GMAIL_SCOPE)) {
      throw refused(
        grant.refreshToken
          ? 'The Gmail permission was not granted'
          : 'Google returned no refresh token',
      );
    }
    if (!grant.account) {
      throw refused('Google returned no ID token naming the account');
    }
    return this.keep(scope, scope.organizationId, {
      googleSubject: grant.account.subject,
      accountEmail: grant.account.email,
      refreshTokenSealed: this.sealer.seal(grant.refreshToken),
      scopes: grant.scopes,
    });
  }

  private async keep(
    scope: ConnectGmailCommand['scope'],
    organizationId: OrganizationId,
    grant: GmailGrantProps,
  ): Promise<AggregateID> {
    const held = await this.connections.findAllOwn(scope);
    const same = held.find((row) => row.googleSubject === grant.googleSubject);
    if (same) {
      same.reconnect(grant, this.clock.now().toDate());
      await this.connections.saveGrant(same);
      return same.id;
    }
    const connection = GmailConnectionEntity.connect({
      organizationId,
      userId: scope.userId,
      label: defaultGmailLabel(grant.accountEmail),
      ...grant,
    });
    const outcome = await this.connections.insert(connection, GMAIL_ACCOUNTS_MAX);
    if (outcome === 'limit_reached') throw new MailGmailAccountLimitReachedError();
    // Connected at the same moment by another request: this one reconnects it.
    if (outcome === 'taken') return this.keep(scope, organizationId, grant);
    return connection.id;
  }

  private async exchange(code: string): Promise<GmailGrant> {
    try {
      return await this.provider.exchange(code);
    } catch (error) {
      // Google's quota (`MAIL_008`) is not a refused code.
      if (error instanceof AppError) throw error;
      throw refused('Google refused the authorization code', error);
    }
  }
}

function refused(detail: string, cause?: unknown) {
  return new MailGmailGrantRefusedError({ detail, cause });
}
