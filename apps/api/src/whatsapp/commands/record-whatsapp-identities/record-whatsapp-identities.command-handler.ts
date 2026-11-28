import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { WhatsappAccountRepositoryPort } from '../../database/whatsapp-account.repository.port';
import { WHATSAPP_ACCOUNT_REPOSITORY } from '../../whatsapp.di-tokens';
import { RecordWhatsappIdentitiesCommand } from './record-whatsapp-identities.command';

/**
 * What a host's device heard of numbers moving to another phone, against the
 * number linked there: the owner's, after they were last confirmed, holds
 * them until they confirm again (§7.5). Every other number's is ignored. A
 * host with no number linked is ignored: its state report already unlinks it.
 */
@CommandHandler(RecordWhatsappIdentitiesCommand)
export class RecordWhatsappIdentitiesCommandHandler
  implements ICommandHandler<RecordWhatsappIdentitiesCommand, void>
{
  private readonly logger = new Logger(RecordWhatsappIdentitiesCommandHandler.name);

  constructor(
    @Inject(WHATSAPP_ACCOUNT_REPOSITORY)
    private readonly accounts: WhatsappAccountRepositoryPort,
  ) {}

  async execute({ hostId, changes }: RecordWhatsappIdentitiesCommand): Promise<void> {
    const found = await this.accounts.findByHostForSystem(hostId);
    if (found.isNone()) return;
    const account = found.unwrap();
    const moved = account.ownerMoved(
      changes.map((change) => ({ phone: change.phone, at: new Date(change.at) })),
    );
    if (!moved) return;
    await this.accounts.saveOwnerMove(account);
    this.logger.warn({
      message: 'The WhatsApp owner’s number moved to another phone; their messages are held',
      accountId: account.id,
    });
  }
}
