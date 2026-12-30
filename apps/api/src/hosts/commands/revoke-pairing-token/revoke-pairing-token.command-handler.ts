import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { HostPairingTokenNotFoundError } from '../../application/host-errors.factory';
import type { HostPairingTokenRepositoryPort } from '../../database/host-pairing-token.repository.port';
import { HOST_PAIRING_TOKEN_REPOSITORY } from '../../hosts.di-tokens';
import { RevokePairingTokenCommand } from './revoke-pairing-token.command';

/** The record stays, so the history of what was minted from where survives. */
@CommandHandler(RevokePairingTokenCommand)
export class RevokePairingTokenCommandHandler
  implements ICommandHandler<RevokePairingTokenCommand, AggregateID>
{
  constructor(
    @Inject(HOST_PAIRING_TOKEN_REPOSITORY)
    private readonly tokens: HostPairingTokenRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: RevokePairingTokenCommand): Promise<AggregateID> {
    const found = await this.tokens.findOneById(command.scope, command.tokenId);
    if (found.isNone()) {
      throw new HostPairingTokenNotFoundError({
        detail: `No pairing token with id ${command.tokenId}`,
      });
    }

    const token = found.unwrap();
    // Revoking twice is the same state as revoking once, and a caller who
    // clicked twice has done nothing wrong.
    token.revoke(this.clock.now().toDate());
    await this.tokens.revoke(token);

    return token.id;
  }
}
