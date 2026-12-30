import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { API_TOKEN_REPOSITORY } from '../../api-tokens.di-tokens';
import { ApiTokenNotFoundError } from '../../application/api-token-errors.factory';
import type { ApiTokenRepositoryPort } from '../../database/api-token.repository.port';
import { RevokeApiTokenCommand } from './revoke-api-token.command';

/**
 * The record is kept (revoked, not deleted) so the audit trail survives.
 * Revoking raises `ApiTokenRevokedDomainEvent`, whose handler drops the
 * credential's cached delegated session.
 */
@CommandHandler(RevokeApiTokenCommand)
export class RevokeApiTokenCommandHandler
  implements ICommandHandler<RevokeApiTokenCommand, AggregateID>
{
  constructor(
    @Inject(API_TOKEN_REPOSITORY)
    private readonly apiTokens: ApiTokenRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: RevokeApiTokenCommand): Promise<AggregateID> {
    const found = await this.apiTokens.findOneById(command.tokenId);
    const token = requireFound(found, ApiTokenNotFoundError);
    // Someone else's token is reported as missing, not forbidden — ids stay
    // unprobeable.
    if (token.userId !== command.userId) throw new ApiTokenNotFoundError();

    // Idempotent: a token revoked already, or by a request beside this one, is
    // what was asked for.
    await this.apiTokens.revoke(token.id, this.clock.now().toDate());

    return token.id;
  }
}
