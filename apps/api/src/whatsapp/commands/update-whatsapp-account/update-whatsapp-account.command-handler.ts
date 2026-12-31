import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler, QueryBus } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { FindBotQuery } from '../../../bots/queries/find-bot/find-bot.query';
import { WhatsappAccountNotFoundError } from '../../application/whatsapp-errors.factory';
import type { WhatsappAccountRepositoryPort } from '../../database/whatsapp-account.repository.port';
import { WHATSAPP_ACCOUNT_REPOSITORY } from '../../whatsapp.di-tokens';
import { UpdateWhatsappAccountCommand } from './update-whatsapp-account.command';

/**
 * Chooses which of the caller's Oppenheimer bots answers them by default on one
 * of their linked numbers, or none. The bot is read as the caller, so another
 * person's bot is not found (`BOTS_001`); while it is the number's default it
 * cannot be deleted (`BOTS_043`).
 */
@CommandHandler(UpdateWhatsappAccountCommand)
export class UpdateWhatsappAccountCommandHandler
  implements ICommandHandler<UpdateWhatsappAccountCommand, AggregateID>
{
  constructor(
    @Inject(WHATSAPP_ACCOUNT_REPOSITORY)
    private readonly accounts: WhatsappAccountRepositoryPort,
    private readonly queryBus: QueryBus,
    private readonly clock: Clock,
  ) {}

  async execute({
    scope,
    accountId,
    answeringBotId,
  }: UpdateWhatsappAccountCommand): Promise<AggregateID> {
    const found = await this.accounts.findOwnById(scope, accountId);
    if (found.isNone()) {
      throw new WhatsappAccountNotFoundError({ extensions: { accountId } });
    }
    const account = found.unwrap();
    if (answeringBotId)
      await this.queryBus.execute(new FindBotQuery({ scope, botId: answeringBotId }));
    account.answerAs(answeringBotId, this.clock.now().toDate());
    await this.accounts.saveAnswering(account);
    return account.id;
  }
}
