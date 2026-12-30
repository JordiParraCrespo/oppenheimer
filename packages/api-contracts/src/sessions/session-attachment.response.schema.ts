import { SESSION_FILE_MAX_BYTES, SESSION_FILE_MEDIA_TYPES } from '@oppenheimer/shared/protocol';
import { uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** A file waiting for the `POST /sessions` that names it in `attachmentIds`. */
export const sessionAttachmentResponseSchema = z
  .object({
    id: uuidSchema.meta({ description: 'What `attachmentIds` names it by.' }),
    mediaType: z.enum(SESSION_FILE_MEDIA_TYPES).meta({
      description:
        'What the bytes are (magic bytes, or text that is only text), never the label the browser gave them.',
    }),
    size: z.number().min(1).max(SESSION_FILE_MAX_BYTES).meta({ description: 'Bytes.' }),
  })
  .meta({ id: 'SessionAttachmentResponseDto' });
