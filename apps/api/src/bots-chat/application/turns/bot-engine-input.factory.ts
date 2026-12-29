import type { BotSteer, BotTurnImage } from '@oppenheimer/backend-agents';
import type { BotSteerTaken } from '../../database/bot-turn.repository.port';
import { BotAttachmentEntity } from '../../domain/messages/bot-attachment.entity';

/** An image as a turn sends it to the engine: its type and its bytes, base64-encoded. */
export function turnImageOf(entity: BotAttachmentEntity, data: Buffer): BotTurnImage {
  return { mimeType: entity.mimeType, data: data.toString('base64') };
}

/**
 * A steer a running turn took, as its engine hands it to the model: its
 * words, under the stored message's id, which `steered` hands back so the
 * transcript can place that message.
 */
export function engineSteerOf(taken: BotSteerTaken): BotSteer {
  return { id: taken.messageId, text: taken.text };
}
