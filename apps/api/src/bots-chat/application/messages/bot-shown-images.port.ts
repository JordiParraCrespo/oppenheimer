import type { BotAttachment, BotId, OrganizationId } from '@oppenheimer/shared';

/** An image a bot shows the person, already known to be one the chat draws. */
export interface ShownImage {
  organizationId: OrganizationId;
  botId: BotId;
  bytes: Buffer;
  mimeType: BotAttachment['mimeType'];
  /** The stored file's, without its dot. */
  extension: string;
  name: string;
}

/** Keeps an image a tool shows as the chat's own, and hands back what the reply carries. */
export interface BotShownImagesPort {
  store(image: ShownImage): Promise<BotAttachment>;
}
