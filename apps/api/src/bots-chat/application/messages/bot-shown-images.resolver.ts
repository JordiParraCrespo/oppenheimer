import { Injectable } from '@nestjs/common';
import type { BotAttachment } from '@oppenheimer/shared';
import { BotAttachmentStoreResolver } from './bot-attachment-store.resolver';
import type { BotShownImagesPort, ShownImage } from './bot-shown-images.port';

/** The images a bot shows in its chat, stored as the chat's own. */
@Injectable()
export class BotShownImagesResolver implements BotShownImagesPort {
  constructor(private readonly attachmentStore: BotAttachmentStoreResolver) {}

  async store(image: ShownImage): Promise<BotAttachment> {
    // No person uploaded it: a bot found it.
    const attachment = await this.attachmentStore.store({ ...image, uploadedByUserId: null });
    return attachment.toMessageAttachment();
  }
}
