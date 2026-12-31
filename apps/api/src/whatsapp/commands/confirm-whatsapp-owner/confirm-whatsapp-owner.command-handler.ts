import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError, Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  WhatsappAccountNotFoundError,
  WhatsappOwnerCodeInvalidError,
  WhatsappOwnerCodeLockedError,
  WhatsappOwnerCodeNoneError,
} from '../../application/whatsapp-errors.factory';
import type { WhatsappAccountRepositoryPort } from '../../database/whatsapp-account.repository.port';
import { WHATSAPP_ACCOUNT_REPOSITORY } from '../../whatsapp.di-tokens';
import { ConfirmWhatsappOwnerCommand } from './confirm-whatsapp-owner.command';

/**
 * The code the owner's number received, entered in Settings: the waiting one,
 * in time and within its tries, makes that number the owner, the only one the
 * linked number answers. Typed in the console, a code sent to a mistyped number
 * is useless to whoever got it. The write is conditional on the code checked,
 * so an entry that raced a new code, or the tries running out, changes nothing
 * and is refused as that.
 */
@CommandHandler(ConfirmWhatsappOwnerCommand)
export class ConfirmWhatsappOwnerCommandHandler
  implements ICommandHandler<ConfirmWhatsappOwnerCommand, AggregateID>
{
  constructor(
    @Inject(WHATSAPP_ACCOUNT_REPOSITORY)
    private readonly accounts: WhatsappAccountRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({ scope, accountId, code }: ConfirmWhatsappOwnerCommand): Promise<AggregateID> {
    const found = await this.accounts.findOwnById(scope, accountId);
    if (found.isNone()) {
      throw new WhatsappAccountNotFoundError({ extensions: { accountId } });
    }
    const account = found.unwrap();
    const usedCodeHash = account.ownerCodeHash;
    const outcome = account.confirmOwner(code, this.clock.now().toDate());
    if (outcome === 'none' || !usedCodeHash) {
      throw new WhatsappOwnerCodeNoneError({
        detail: 'Name your own number first; a code is sent to it.',
      });
    }
    if (outcome === 'locked') throw lockedError();
    if (outcome === 'expired') {
      throw new WhatsappOwnerCodeInvalidError({
        detail: 'The code has expired: ask for a new one.',
      });
    }
    const landed = await this.accounts.saveOwner(account, usedCodeHash);
    if (outcome === 'wrong') {
      if (!landed) throw lockedError();
      throw new WhatsappOwnerCodeInvalidError({
        detail: 'That is not the code sent to your number.',
      });
    }
    if (!landed) {
      throw new WhatsappOwnerCodeInvalidError({
        detail: 'A newer code was asked for, or the tries ran out: use the latest code.',
      });
    }
    return account.id;
  }
}

function lockedError(): AppError {
  return new WhatsappOwnerCodeLockedError({
    detail: 'Ask for a new code to try again.',
  });
}
