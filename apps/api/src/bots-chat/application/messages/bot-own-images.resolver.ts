import { Inject, Injectable } from '@nestjs/common';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { BOT_ATTACHMENT_FILES, BOT_ATTACHMENT_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotAttachmentRepositoryPort } from '../../database/bot-attachment.repository.port';
import type { BotAttachmentEntity } from '../../domain/messages/bot-attachment.entity';
import type { BotAttachmentFilesPort } from '../../infrastructure/bot-attachment-files.port';
import type { BotOwnImagesPort } from './bot-own-images.port';

/** The rows from the repository, the bytes from storage. */
@Injectable()
export class BotOwnImagesResolver implements BotOwnImagesPort {
  constructor(
    @Inject(BOT_ATTACHMENT_REPOSITORY) private readonly attachments: BotAttachmentRepositoryPort,
    @Inject(BOT_ATTACHMENT_FILES) private readonly files: BotAttachmentFilesPort,
  ) {}

  findMany(
    organizationId: OrganizationId,
    botId: BotId,
    ids: readonly string[],
  ): Promise<BotAttachmentEntity[]> {
    return this.attachments.findManyForBot(organizationId, botId, ids);
  }

  read(image: BotAttachmentEntity): Promise<Buffer | null> {
    return this.files.read(image.storageKey).catch(() => null);
  }
}
