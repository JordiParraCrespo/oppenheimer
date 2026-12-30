import { BOT_IMAGE_MIME_TYPES } from '@oppenheimer/shared';
import { uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** An image in a bot's chat: picked in the composer, or carried by a message of yours. */
export const botAttachmentResponseSchema = z
  .object({
    id: uuidSchema,
    mimeType: z.enum(BOT_IMAGE_MIME_TYPES),
    sizeBytes: z.number().meta({ description: 'Its size in bytes.' }),
    name: z.string().meta({ description: 'The file name it was uploaded with; may be empty.' }),
  })
  .meta({ id: 'BotAttachmentResponseDto' });
