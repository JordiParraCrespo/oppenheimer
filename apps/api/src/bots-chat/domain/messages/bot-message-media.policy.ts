import { BOT_IMAGE_MIME_TYPES, type BotAttachment } from '@oppenheimer/shared';
import { BOT_PENDING_MEDIA_KINDS, type BotPendingMedia } from './bot-message.entity';

/** A stored attachment, narrowed once; one the mapper did not write is dropped. */
export function toAttachment(raw: Record<string, unknown>): BotAttachment[] {
  const mimeType = BOT_IMAGE_MIME_TYPES.find((known) => known === raw.mimeType);
  if (!mimeType || typeof raw.id !== 'string') return [];
  return [
    {
      id: raw.id,
      mimeType,
      sizeBytes: typeof raw.sizeBytes === 'number' ? raw.sizeBytes : 0,
      name: typeof raw.name === 'string' ? raw.name : '',
    },
  ];
}

/** A stored pending media, or null for none or a kind this version does not read. */
export function toPendingMedia(
  value: Record<string, unknown> | null | undefined,
): BotPendingMedia | null {
  const kind = BOT_PENDING_MEDIA_KINDS.find((known) => known === value?.kind);
  if (!kind) return null;
  const quote = typeof value?.quote === 'string' && value.quote.trim() ? value.quote : null;
  return quote ? { kind, quote } : { kind };
}
