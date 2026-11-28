import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { WhatsappAccountRepositoryPort } from '../../database/whatsapp-account.repository.port';
import { WhatsappErrors } from '../../domain/whatsapp.errors';
import { WHATSAPP_ACCOUNT_REPOSITORY } from '../../whatsapp.di-tokens';
import { TrustWhatsappOwnerCommand } from './trust-whatsapp-owner.command';

/**
 * "It's me", from Settings: the owner, signed in, says the number that moved
 * to another phone is still theirs, and its messages are answered again
 * (§7.5). Confirming it again by code does the same. A number with no owner
 * confirmed has nothing to trust (`WHATSAPP_015`); one that is not held is
 * left as it is.
 */
@CommandHandler(TrustWhatsappOwnerCommand)
export class TrustWhatsappOwnerCommandHandler
  implements ICommandHandler<TrustWhatsappOwnerCommand, AggregateID>
{
  constructor(
    @Inject(WHATSAPP_ACCOUNT_REPOSITORY)
    private readonly accounts: WhatsappAccountRepositoryPort,
  ) {}

  async execute({ scope, accountId }: TrustWhatsappOwnerCommand): Promise<AggregateID> {
    const found = await this.accounts.findOwnById(scope, accountId);
    if (found.isNone()) {
      throw new AppError(WhatsappErrors.ACCOUNT_NOT_FOUND, { extensions: { accountId } });
    }
    const account = found.unwrap();
    if (!account.ownerPhone) throw new AppError(WhatsappErrors.OWNER_NOT_CONFIRMED);
    if (!account.isOwnerHeld) return account.id;
    account.trustOwner(new Date());
    await this.accounts.saveOwnerMove(account);
    return account.id;
  }
}
