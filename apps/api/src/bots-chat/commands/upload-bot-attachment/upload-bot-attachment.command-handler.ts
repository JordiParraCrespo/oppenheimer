import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { BOT_IMAGE_MAX_BYTES, BOT_IMAGE_MIME_TYPES, botTakesImages } from '@oppenheimer/shared';
import { SESSION_FILE_TYPES, sniffSessionFile } from '@oppenheimer/shared/protocol';
import type { BotLookupPort } from '../../../bots/application/bot-lookup.port';
import { BOT_LOOKUP } from '../../../bots/bots.di-tokens';
import {
  BotsChatAttachmentTooLargeError,
  BotsChatAttachmentTypeUnsupportedError,
  BotsChatModelTakesNoImagesError,
} from '../../application/bots-chat-errors.factory';
import { BotAttachmentStorePolicy } from '../../application/messages/bot-attachment-store.policy';
import { isBotImageMimeType, isImageTooLarge } from '../../domain/messages/bot-attachment.entity';
import { UploadBotAttachmentCommand } from './upload-bot-attachment.command';

/**
 * An image picked in a bot's composer, stored before the
 * message is sent so the composer can show it, and refuse it, while the
 * person is still writing. It is known by its bytes, never by the type the
 * browser gave it, through the table a session's files are judged by. A bot
 * whose model reads no images is refused here, before anything is stored.
 * An upload never sent is swept after a day.
 */
@CommandHandler(UploadBotAttachmentCommand)
export class UploadBotAttachmentCommandHandler
  implements ICommandHandler<UploadBotAttachmentCommand, string>
{
  constructor(
    @Inject(BOT_LOOKUP) private readonly lookup: BotLookupPort,
    private readonly attachmentStore: BotAttachmentStorePolicy,
  ) {}

  async execute({ scope, botId, file, name }: UploadBotAttachmentCommand): Promise<string> {
    const bot = await this.lookup.bot(scope, botId);
    if (!botTakesImages(bot.provider)) {
      throw new BotsChatModelTakesNoImagesError({
        detail: `A bot on ${bot.provider} reads no images`,
        extensions: { provider: bot.provider },
      });
    }
    if (isImageTooLarge(file.length)) {
      throw new BotsChatAttachmentTooLargeError({
        detail: `That image is ${file.length} bytes; the limit is ${BOT_IMAGE_MAX_BYTES}.`,
        extensions: { maxBytes: BOT_IMAGE_MAX_BYTES },
      });
    }
    const mimeType = sniffSessionFile(file);
    if (!mimeType || !isBotImageMimeType(mimeType)) {
      throw new BotsChatAttachmentTypeUnsupportedError({
        detail: `Use one of: ${BOT_IMAGE_MIME_TYPES.join(', ')}.`,
        extensions: { acceptedMimeTypes: [...BOT_IMAGE_MIME_TYPES] },
      });
    }
    const extension = SESSION_FILE_TYPES.find((type) => type.mediaType === mimeType)?.extension;
    const attachment = await this.attachmentStore.store({
      organizationId: bot.organizationId,
      botId: bot.id,
      uploadedByUserId: scope.userId,
      mimeType,
      name,
      bytes: file,
      extension: (extension ?? '.bin').slice(1),
    });
    return attachment.id;
  }
}
