import { Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import {
  BOT_IMAGE_MAX_BYTES,
  type BotAttachment,
  type BotId,
  type OrganizationId,
  type UserId,
} from '@oppenheimer/shared';
import { SESSION_FILE_TYPES, sniffSessionFile } from '@oppenheimer/shared/protocol';
import type { SlackImage } from '../../../slack/domain/slack-inbound.policy';
import {
  FindSlackImagesQuery,
  type SlackImageFetched,
} from '../../../slack/queries/find-slack-images/find-slack-images.query';
import {
  BotAttachmentEntity,
  isBotImageMimeType,
} from '../../domain/messages/bot-attachment.entity';
import { BotAttachmentStorePolicy } from '../messages/bot-attachment-store.policy';

/** Where the images came from and who shared them: the owner, through the bot's Slack app. */
export interface BotSlackImagesSource {
  organizationId: OrganizationId;
  botId: BotId;
  slackAccountId: string;
  ownerUserId: UserId;
  images: readonly SlackImage[];
}

/**
 * The images the owner shared on Slack, as a console upload's are kept:
 * fetched as the bot's app, known by their bytes (never by the type Slack
 * gave), stored as uploads of the owner's, and answered in the message's
 * order for the turn's opening to carry. One that is not an image a bot
 * reads, or did not come, is left out and counted, so the turn can say so.
 * An image stored for a turn that is then not queued (a delivery twice) is
 * an unsent upload, which the daily sweep deletes.
 */
@Injectable()
export class BotSlackImagesResolver {
  constructor(
    private readonly queries: QueryBus,
    private readonly attachmentStore: BotAttachmentStorePolicy,
  ) {}

  async store(source: BotSlackImagesSource): Promise<{ stored: BotAttachment[]; unread: number }> {
    if (source.images.length === 0) return { stored: [], unread: 0 };
    const fetched = await this.queries.execute<FindSlackImagesQuery, SlackImageFetched[]>(
      new FindSlackImagesQuery({
        organizationId: source.organizationId,
        accountId: source.slackAccountId,
        botId: source.botId,
        images: source.images,
        maxBytes: BOT_IMAGE_MAX_BYTES,
      }),
    );
    const stored: BotAttachment[] = [];
    for (const image of fetched) {
      const attachment = await this.keep(source, image);
      if (attachment) stored.push(attachment.toMessageAttachment());
    }
    return { stored, unread: source.images.length - stored.length };
  }

  private async keep(
    source: BotSlackImagesSource,
    image: SlackImageFetched,
  ): Promise<BotAttachmentEntity | null> {
    const mimeType = sniffSessionFile(image.bytes);
    if (!mimeType || !isBotImageMimeType(mimeType) || image.bytes.length === 0) return null;
    const extension = SESSION_FILE_TYPES.find((type) => type.mediaType === mimeType)?.extension;
    return this.attachmentStore.store({
      organizationId: source.organizationId,
      botId: source.botId,
      uploadedByUserId: source.ownerUserId,
      mimeType,
      name: image.name,
      bytes: image.bytes,
      extension: (extension ?? '.bin').slice(1),
    });
  }
}
