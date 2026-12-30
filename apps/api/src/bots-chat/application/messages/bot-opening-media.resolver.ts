import { Inject, Injectable } from '@nestjs/common';
import { BOT_MESSAGE_REPOSITORY, BOT_OPENING_MEDIA_READERS } from '../../bots-chat.di-tokens';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import { withQuote } from '../../domain/channels/bot-channel-turn.policy';
import type { BotMessageEntity } from '../../domain/messages/bot-message.entity';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import { BotAttachmentStoreResolver } from './bot-attachment-store.resolver';
import type { BotOpeningImage, BotOpeningMediaReaderPort } from './bot-opening-media-reader.port';

/**
 * Reads the media a turn's opening message still carries, before the turn is
 * asked it: the reader for its kind answers the words, which replace the
 * message's placeholder and are kept, so the chat and every later turn read
 * them too and the media is never read twice. The images a reader answers
 * are stored as the chat's own, as a bot's shown image is (no person
 * uploaded them), and the message carries them from then on: the turn is
 * sent them like any image of yours. A reply's quote, kept with the media,
 * goes back before the words (`withQuote`). A message with nothing pending, or of a
 * kind no reader takes, is left as it is.
 */
@Injectable()
export class BotOpeningMediaResolver {
  constructor(
    @Inject(BOT_MESSAGE_REPOSITORY) private readonly messages: BotMessageRepositoryPort,
    private readonly attachmentStore: BotAttachmentStoreResolver,
    @Inject(BOT_OPENING_MEDIA_READERS)
    private readonly readers: readonly BotOpeningMediaReaderPort[],
  ) {}

  async read(turn: BotTurnEntity, opening: BotMessageEntity | null): Promise<void> {
    const pending = opening?.pendingMedia;
    if (!opening || !pending) return;
    const reader = this.readers.find((candidate) => candidate.kind === pending.kind);
    if (!reader) return;
    const reading = await reader.read(turn, opening);
    const images = await Promise.all(
      (reading.images ?? []).map((image) => this.store(opening, image)),
    );
    opening.read(
      withQuote(reading.words, pending.quote),
      images.map((image) => image.toMessageAttachment()),
    );
    await this.messages.saveReading(opening);
  }

  /**
   * One image, stored unclaimed: the message's save claims it, and one a
   * failed save leaves behind is swept with the other unclaimed images.
   */
  private store(opening: BotMessageEntity, image: BotOpeningImage) {
    return this.attachmentStore.store({
      organizationId: opening.organizationId,
      botId: opening.botId,
      uploadedByUserId: null,
      mimeType: image.mimeType,
      name: image.name,
      bytes: image.data,
      extension: image.name.split('.').pop() ?? 'bin',
    });
  }
}
