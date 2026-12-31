import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  WhatsappAccountNotFoundError,
  WhatsappOwnerNotConfirmedError,
} from '../../application/whatsapp-errors.factory';
import type { WhatsappAccountRepositoryPort } from '../../database/whatsapp-account.repository.port';
import { WHATSAPP_ACCOUNT_REPOSITORY } from '../../whatsapp.di-tokens';
import { TrustWhatsappOwnerCommand } from './trust-whatsapp-owner.command';

/**
 * "It's me", from Settings: the owner, signed in, says the number that moved
 * to another phone is still theirs, and its messages are answered again
 *. Confirming it again by code does the same. A number with no owner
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
    private readonly clock: Clock,
  ) {}

  async execute({ scope, accountId }: TrustWhatsappOwnerCommand): Promise<AggregateID> {
    const found = await this.accounts.findOwnById(scope, accountId);
    if (found.isNone()) {
      throw new WhatsappAccountNotFoundError({ extensions: { accountId } });
    }
    const account = found.unwrap();
    if (!account.ownerPhone) throw new WhatsappOwnerNotConfirmedError();
    if (!account.isOwnerHeld) return account.id;
    account.trustOwner(this.clock.now().toDate());
    await this.accounts.saveOwnerTrusted(account);
    return account.id;
  }
}
