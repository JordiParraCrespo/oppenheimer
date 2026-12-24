import { Inject, Injectable } from '@nestjs/common';
import type { BotTurnImage } from '@oppenheimer/backend-agents';
import { type BotSlashCommand, parseBotSlashCommand } from '@oppenheimer/shared';
import { BotAttachmentMapper } from '../../bot-attachment.mapper';
import {
  BOT_ATTACHMENT_FILES,
  BOT_ATTACHMENT_REPOSITORY,
  BOT_MESSAGE_REPOSITORY,
} from '../../bots-chat.di-tokens';
import type { BotAttachmentRepositoryPort } from '../../database/bot-attachment.repository.port';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import { attachedImagesNote } from '../../domain/messages/bot-image.policy';
import type { BotMessageEntity } from '../../domain/messages/bot-message.entity';
import { botTurnPrompt } from '../../domain/tools/bot-prompt.policy';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import type { BotAttachmentFilesPort } from '../../infrastructure/bot-attachment-files.port';
import { BotsChatAttachmentNotFoundError } from '../bots-chat-errors.factory';
import { BotOpeningMediaResolver } from '../messages/bot-opening-media.resolver';

/** What a turn is asked: the words, and the images that came with them. */
export interface BotTurnOpening {
  prompt: string;
  images: BotTurnImage[];
  /**
   * The `/<name>` your message opens with, when it does:
   * only a person's message runs a skill, never an event's text.
   */
  command: BotSlashCommand | null;
  /** The message itself: yours, or the event Oppenheimer told the bot; null when gone. */
  message: BotMessageEntity | null;
}

/**
 * The message that opened a turn, as the engine is sent it: `botTurnPrompt`'s
 * words, and the images your message carried, read from storage in the order
 * you attached them. Only this turn's images are sent; earlier ones stay in the
 * chat, and the history says they were there. An image that cannot be read
 * fails the turn rather than answering without it. Media the message still
 * has to read (a WhatsApp voice note) is read first, so its words are what
 * the turn is asked.
 */
@Injectable()
export class BotTurnOpeningResolver {
  constructor(
    @Inject(BOT_MESSAGE_REPOSITORY) private readonly messages: BotMessageRepositoryPort,
    @Inject(BOT_ATTACHMENT_REPOSITORY) private readonly attachments: BotAttachmentRepositoryPort,
    @Inject(BOT_ATTACHMENT_FILES) private readonly files: BotAttachmentFilesPort,
    private readonly mapper: BotAttachmentMapper,
    private readonly media: BotOpeningMediaResolver,
  ) {}

  async resolve(turn: BotTurnEntity): Promise<BotTurnOpening> {
    const opening = await this.messages.findOpening(turn.organizationId, turn.id);
    await this.media.read(turn, opening);
    const command = opening?.role === 'user' ? parseBotSlashCommand(opening.content) : null;
    if (!opening?.attachments.length) {
      return { prompt: botTurnPrompt(opening), images: [], command, message: opening };
    }
    const prompt = [botTurnPrompt(opening).trim(), attachedImagesNote(opening.attachments)]
      .filter(Boolean)
      .join('\n\n');
    const stored = await this.attachments.findForMessage(turn.organizationId, opening.id);
    const images = await Promise.all(
      opening.attachments.map(async ({ id }) => {
        const attachment = stored.find((candidate) => candidate.id === id);
        const data = attachment
          ? await this.files.read(attachment.storageKey).catch(() => null)
          : null;
        if (!attachment || !data) {
          throw new BotsChatAttachmentNotFoundError({
            detail: `An image the message carries (${id}) could not be read`,
          });
        }
        return this.mapper.toTurnImage(attachment, data);
      }),
    );
    return { prompt, images, command, message: opening };
  }
}
